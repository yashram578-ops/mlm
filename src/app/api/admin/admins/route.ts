import { z } from 'zod';
import { ADMIN_COLUMNS, adminFields, adminProblem, getAdmin, ownPassword, setAccess } from '@/server/admins.ts';
import { one, pool, rows, transaction } from '@/server/db.ts';
import { confirmPassword } from '@/server/login.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '@/server/password.ts';
import { accessList } from '@/server/permissions.ts';
import { route } from '@/server/route.ts';

const query = z.object({ search: z.string().trim().max(100).default(''), active: z.enum(['true', 'false']).optional(), after: z.coerce.number().int().min(0).default(0) });
const PAGE = 50;

export const GET = route({ who: 'admins:view', query }, async ({ query }) => {
  const list = await rows<{ id: number }>(pool, `SELECT ${ADMIN_COLUMNS} FROM admins a JOIN logins l ON l.id = a.login_id
    WHERE a.id > $1 AND ($2 = '' OR strpos(lower(a.full_name || ' ' || a.email || ' ' || a.mobile), lower($2)) > 0) AND ($3::boolean IS NULL OR a.is_active = $3)
    ORDER BY a.id LIMIT ${PAGE + 1}`, [query.after, query.search, query.active ?? null]);
  const admins = list.slice(0, PAGE);
  return { admins, next: list.length > PAGE ? admins.at(-1)!.id : null };
});

const body = z.strictObject({ ...adminFields, isSuper: z.boolean().default(false), access: accessList.default([]), password: ownPassword });

export const POST = route({ who: 'super', body }, async ({ actor, body, audit }) => {
  await confirmPassword(actor, body.password);
  const oneTimePassword = newOneTimePassword(), hash = await hashPassword(oneTimePassword);
  const access = body.isSuper ? [] : body.access;             // a super admin can already open everything
  try {
    return await transaction(async db => {
      const login = await one<{ id: number }>(db, `INSERT INTO logins (kind, login_name, password_hash, must_change_password, one_time_expires_at)
        VALUES ('admin', $1, $2, true, now() + $3 * interval '1 hour') RETURNING id`, [body.email, hash, ONE_TIME_HOURS]);
      const made = await one<{ id: number }>(db, `INSERT INTO admins (login_id, full_name, email, mobile, is_super, created_by)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [login!.id, body.fullName, body.email, body.mobile, body.isSuper, actor.adminId]);
      await setAccess(db, made!.id, access, actor.adminId);
      await audit(db, { action: 'admin_created', entity: 'admin', entityId: made!.id, new: { fullName: body.fullName, email: body.email, mobile: body.mobile, isSuper: body.isSuper, access } });
      return { admin: await getAdmin(db, made!.id), oneTimePassword, validHours: ONE_TIME_HOURS };   // shown only this once
    });
  } catch (e) { throw adminProblem(e); }
});
