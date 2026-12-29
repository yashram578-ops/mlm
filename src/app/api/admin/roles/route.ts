import { z } from 'zod';
import { one, pool, rows, transaction } from '@/server/db.ts';
import { getRole, ROLE_COLUMNS, roleFields, roleProblem, setRoleAccess, type Role } from '@/server/roles.ts';
import { MODULE_ACTIONS, type Module } from '@/server/permissions.ts';
import { route } from '@/server/route.ts';

/** Everything the "Choose access" page needs: ready-made roles, and what can be allowed in each module. */
export const GET = route({ who: 'admins:view' }, async () => {
  const [roles, modules] = await Promise.all([rows<Role>(pool, `SELECT ${ROLE_COLUMNS} FROM roles r ORDER BY r.name`), rows<{ code: Module; name: string }>(pool, 'SELECT code, name FROM modules ORDER BY name')]);
  return { roles, modules: modules.map(m => ({ ...m, actions: MODULE_ACTIONS[m.code] })) };
});

export const POST = route({ who: 'super', body: z.strictObject(roleFields) }, async ({ body, audit }) => {
  try {
    return await transaction(async db => {
      const { id } = (await one<{ id: number }>(db, 'INSERT INTO roles (name) VALUES ($1) RETURNING id', [body.name]))!;
      await setRoleAccess(db, id, body.access);
      await audit(db, { action: 'role_created', entity: 'role', entityId: id, new: body });
      return { role: await getRole(db, id) };
    });
  } catch (e) { throw roleProblem(e); }
});
