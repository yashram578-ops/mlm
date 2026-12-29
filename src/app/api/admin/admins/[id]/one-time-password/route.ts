import { z } from 'zod';
import { getAdmin, ownPassword } from '@/server/admins.ts';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { confirmPassword, giveOneTimePassword } from '@/server/login.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '@/server/password.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'super', body: z.strictObject({ password: ownPassword }) }, async ({ actor, id, body, audit }) => {
  if (id === actor.adminId) throw new ApiError(409, 'OWN_ACCOUNT', 'Change your own password from your account page.');
  await confirmPassword(actor, body.password);
  const oneTimePassword = newOneTimePassword(), hash = await hashPassword(oneTimePassword);
  return transaction(async db => {
    const admin = await getAdmin(db, id, true);
    await giveOneTimePassword(db, admin.loginId, hash);
    await audit(db, { action: 'one_time_password_given', entity: 'admin', entityId: id });
    return { oneTimePassword, validHours: ONE_TIME_HOURS };
  });
});
