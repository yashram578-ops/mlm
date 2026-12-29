import { z } from 'zod';
import { reason } from '@/server/admin-members.ts';
import { ownPassword } from '@/server/admins.ts';
import { lockCustomer } from '@/server/customers.ts';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { confirmPassword, giveOneTimePassword } from '@/server/login.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '@/server/password.ts';
import { route } from '@/server/route.ts';

/** "reason" says how staff checked that this is really the customer. */
export const POST = route({ who: 'retail_customers:reset_password', body: z.strictObject({ password: ownPassword, reason }) }, async ({ actor, id, body, audit }) => {
  await confirmPassword(actor, body.password);
  const oneTimePassword = newOneTimePassword(), hash = await hashPassword(oneTimePassword);
  return transaction(async db => {
    const c = await lockCustomer(db, id);
    if (c.isBlocked) throw new ApiError(409, 'CUSTOMER_BLOCKED', 'This customer is blocked. Unblock them first.');
    await giveOneTimePassword(db, c.loginId, hash);
    await audit(db, { action: 'one_time_password_given', entity: 'customer', entityId: id, reason: body.reason });
    return { oneTimePassword, validHours: ONE_TIME_HOURS };
  });
});
