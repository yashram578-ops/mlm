import { z } from 'zod';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { confirmPassword } from '@/server/login.ts';
import { checkPassword, hashPassword, passwordProblem } from '@/server/password.ts';
import { route } from '@/server/route.ts';
import { endSessions } from '@/server/session.ts';

const body = z.strictObject({ currentPassword: z.string().max(200).optional(), newPassword: z.string().max(200) });

export const POST = route({ who: 'loggedIn', body, beforePasswordChange: true }, async ({ actor, body, audit }) => {
  if (actor.switchAdminId) throw new ApiError(403, 'NOT_ALLOWED', 'An admin cannot change a member\'s password here.');
  // After a one-time password the person has just typed it, so it is not asked again.
  if (!actor.mustChangePassword) {
    if (!body.currentPassword) throw new ApiError(400, 'CURRENT_PASSWORD_NEEDED', 'Type your current password.');
    await confirmPassword(actor, body.currentPassword);
  }
  const problem = passwordProblem(body.newPassword, [actor.loginName, actor.loginName.replace(/^alm/, ''), actor.loginName.split('@')[0]!], actor.kind === 'admin' ? 10 : 8);
  if (problem) throw new ApiError(400, 'WEAK_PASSWORD', problem);
  const hash = await hashPassword(body.newPassword);

  await transaction(async db => {
    const { rows } = await db.query('SELECT password_hash FROM logins WHERE id = $1 FOR UPDATE', [actor.loginId]);
    if (await checkPassword(body.newPassword, rows[0].password_hash)) throw new ApiError(400, 'SAME_PASSWORD', 'Choose a password that is different from the old one.');
    await db.query(`UPDATE logins SET password_hash = $2, must_change_password = false, one_time_expires_at = NULL, failed_attempts = 0, locked_until = NULL WHERE id = $1`, [actor.loginId, hash]);
    await endSessions(db, actor.loginId, actor.sessionId);     // other phones and computers are logged out
    await audit(db, { action: 'password_changed', entity: 'login', entityId: actor.loginId });
  });
});
