import { z } from 'zod';
import { lockMember, reason } from '@/server/admin-members.ts';
import { ownPassword } from '@/server/admins.ts';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { confirmPassword, giveOneTimePassword } from '@/server/login.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '@/server/password.ts';
import { route } from '@/server/route.ts';

/** "reason" says how staff checked that this is really the member. */
export const POST = route({ who: 'members:reset_password', body: z.strictObject({ password: ownPassword, reason }) }, async ({ actor, id, body, audit }) => {
  await confirmPassword(actor, body.password);
  const oneTimePassword = newOneTimePassword(), hash = await hashPassword(oneTimePassword);
  return transaction(async db => {
    const m = await lockMember(db, id);
    if (m.status === 'blocked') throw new ApiError(409, 'MEMBER_BLOCKED', 'This member is blocked. Unblock them first.');
    await giveOneTimePassword(db, m.loginId, hash);
    await audit(db, { action: 'one_time_password_given', entity: 'member', entityId: id, reason: body.reason });
    return { oneTimePassword, validHours: ONE_TIME_HOURS };
  });
});
