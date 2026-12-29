import { z } from 'zod';
import { one, type Db } from './db.ts';
import { ApiError, notFound, brokenRule } from './errors.ts';
import { accessList, type Permission } from './permissions.ts';

export const roleFields = { name: z.string().trim().min(2, 'Type a name.').max(60), access: accessList };
export const ROLE_COLUMNS = `r.id, r.name, ARRAY(SELECT module_code || ':' || action FROM role_permissions WHERE role_id = r.id ORDER BY 1) AS access`;
export type Role = { id: number; name: string; access: Permission[] };

export async function getRole(db: Db, id: number): Promise<Role> {
  const role = await one<Role>(db, `SELECT ${ROLE_COLUMNS} FROM roles r WHERE r.id = $1 FOR UPDATE`, [id]);
  if (!role) throw notFound('This role');
  return role;
}
export async function setRoleAccess(db: Db, id: number, access: Permission[]): Promise<void> {
  await db.query('DELETE FROM role_permissions WHERE role_id = $1', [id]);
  await db.query(`INSERT INTO role_permissions (role_id, module_code, action) SELECT $1, split_part(p, ':', 1), split_part(p, ':', 2) FROM unnest($2::text[]) p`, [id, access]);
}
export const roleProblem = (e: unknown) => brokenRule(e) === 'roles_name_key' ? new ApiError(409, 'NAME_USED', 'A role with this name already exists.') : e;
