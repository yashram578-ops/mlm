import { z } from 'zod';
import { reason } from '@/server/admin-members.ts';
import { customerDetails, lockCustomer } from '@/server/customers.ts';
import { pool, transaction } from '@/server/db.ts';
import { ApiError, brokenRule } from '@/server/errors.ts';
import { personFields } from '@/server/members.ts';
import { route } from '@/server/route.ts';
import { endSessions } from '@/server/session.ts';

export const GET = route({ who: 'retail_customers:view' }, async ({ id }) => ({ customer: await customerDetails(pool, id) }));

const changes = z.strictObject({ fullName: personFields.fullName, mobile: personFields.mobile, email: z.email('Type a correct email.').max(200).toLowerCase().nullable() }).partial();
const body = z.strictObject({ blocked: z.boolean().optional(), changes: changes.optional(), reason }).refine(b => (b.blocked === undefined) !== (b.changes === undefined), 'Block, or correct the details. Not both together.');
const FIELDS = ['fullName', 'mobile', 'email'] as const;

/** Block or unblock, or correct the name, mobile number or email. The mobile number is the login, so a new one logs the customer out everywhere. The password stays. */
export const PATCH = route({ who: 'retail_customers:edit', body }, async ({ id, body, audit }) => {
  try {
    return await transaction(async db => {
      const c = await lockCustomer(db, id);
      if (body.blocked !== undefined && c.isBlocked !== body.blocked) {
        await db.query('UPDATE customers SET is_blocked = $2 WHERE id = $1', [id, body.blocked]);
        if (body.blocked) await endSessions(db, c.loginId);
        await audit(db, { action: body.blocked ? 'customer_blocked' : 'customer_unblocked', entity: 'customer', entityId: id, reason: body.reason });
      }
      if (body.changes) {
        const now = { ...c, ...body.changes }, keys = FIELDS.filter(k => now[k] !== c[k]), pick = (from: typeof now) => Object.fromEntries(keys.map(k => [k, from[k]]));
        if (!keys.length) throw new ApiError(400, 'NOTHING_TO_CHANGE', 'These details are already saved.');
        await db.query('UPDATE customers SET full_name = $2, mobile = $3, email = $4 WHERE id = $1', [id, now.fullName, now.mobile, now.email]);
        if (now.mobile !== c.mobile) { await db.query('UPDATE logins SET login_name = $2 WHERE id = $1', [c.loginId, now.mobile]); await endSessions(db, c.loginId); }
        await audit(db, { action: 'customer_corrected', entity: 'customer', entityId: id, old: pick(c), new: pick(now), reason: body.reason });
      }
      return { customer: await customerDetails(db, id) };
    });
  } catch (e) {
    if (['customers_mobile_key', 'logins_kind_login_name_key'].includes(brokenRule(e) ?? '')) throw new ApiError(409, 'MOBILE_USED', 'Another customer already uses this mobile number.');
    throw e;
  }
});
