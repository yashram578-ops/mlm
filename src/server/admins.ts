import { z } from 'zod';
import { one, type Db } from './db.ts';
import { ApiError, notFound, brokenRule } from './errors.ts';
import type { Permission } from './permissions.ts';

export const adminFields = {
  fullName: z.string().trim().min(2, 'Type the full name.').max(100),
  email: z.email('Type a correct email.').max(200).transform(e => e.toLowerCase()),
  mobile: z.string().regex(/^[6-9]\d{9}$/, 'Type a correct 10-digit mobile number.'),
};
export const ownPassword = z.string().min(1, 'Type your password.').max(200);

export type Admin = {
  id: number; loginId: number; fullName: string; email: string; mobile: string;
  isSuper: boolean; isActive: boolean; lastLoginAt: Date | null; createdAt: Date; access: Permission[];
};
export const ADMIN_COLUMNS = `a.id, a.login_id AS "loginId", a.full_name AS "fullName", a.email, a.mobile, a.is_super AS "isSuper",
  a.is_active AS "isActive", l.last_login_at AS "lastLoginAt", a.created_at AS "createdAt"`;

export async function getAdmin(db: Db, id: number, lock = false): Promise<Admin> {
  const admin = await one<Admin>(db, `SELECT ${ADMIN_COLUMNS},
      ARRAY(SELECT module_code || ':' || action FROM admin_permissions WHERE admin_id = a.id ORDER BY 1) AS access
    FROM admins a JOIN logins l ON l.id = a.login_id WHERE a.id = $1 ${lock ? 'FOR UPDATE OF a' : ''}`, [id]);
  if (!admin) throw notFound('This admin');
  return admin;
}

export async function setAccess(db: Db, adminId: number, access: Permission[], givenBy: number): Promise<void> {
  await db.query('DELETE FROM admin_permissions WHERE admin_id = $1', [adminId]);
  await db.query(`INSERT INTO admin_permissions (admin_id, module_code, action, granted_by)
    SELECT $1, split_part(p, ':', 1), split_part(p, ':', 2), $3 FROM unnest($2::text[]) p`, [adminId, access, givenBy]);
}

export function adminProblem(e: unknown): unknown {
  const rule = brokenRule(e);
  if (rule === 'admins_email_key' || rule === 'admins_mobile_key' || rule === 'logins_kind_login_name_key') {
    return new ApiError(409, 'ALREADY_ADMIN', 'This person already has an admin account.');
  }
  if (e instanceof Error && e.message.includes('last super admin')) {
    return new ApiError(409, 'LAST_SUPER_ADMIN', 'The last super admin cannot be turned off.');
  }
  return e;
}
