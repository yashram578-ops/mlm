import { z } from 'zod';
import { adminFields, adminProblem, getAdmin } from '@/server/admins.ts';
import { pool, transactionAgain } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { endSessions } from '@/server/session.ts';

export const GET = route({ who: 'admins:view' }, async ({ id }) => ({ admin: await getAdmin(pool, id) }));

const body = z.strictObject({ ...adminFields, isActive: z.boolean() }).partial().refine(b => Object.keys(b).length > 0, 'Nothing to change.');

export const PATCH = route({ who: 'super', body }, async ({ actor, id, body, audit }) => {
  if (id === actor.adminId && body.isActive === false) throw new ApiError(409, 'OWN_ACCOUNT', 'You cannot turn off your own account.');
  try {
    return await transactionAgain(async db => {
      const old = await getAdmin(db, id, true), now = { ...old, ...body };
      await db.query('UPDATE admins SET full_name = $2, email = $3, mobile = $4, is_active = $5 WHERE id = $1', [id, now.fullName, now.email, now.mobile, now.isActive]);
      if (now.email !== old.email) await db.query('UPDATE logins SET login_name = $2 WHERE id = $1', [old.loginId, now.email]);
      if (!now.isActive) await endSessions(db, old.loginId);      // logged out immediately
      const keys = (Object.keys(body) as (keyof typeof body)[]).filter(k => old[k] !== body[k]);
      const pick = (from: typeof body) => Object.fromEntries(keys.map(k => [k, from[k]]));
      if (keys.length) await audit(db, { action: 'admin_changed', entity: 'admin', entityId: id, old: pick(old), new: pick(body) });
      return { admin: await getAdmin(db, id) };
    });
  } catch (e) { throw adminProblem(e); }
});
