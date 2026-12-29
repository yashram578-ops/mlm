import { one, pool, type Db } from './db.ts';
import { ApiError } from './errors.ts';
import { checkPassword, ONE_TIME_HOURS, pretendToCheck } from './password.ts';
import { endSessions, type Kind } from './session.ts';

const TRIES = 5, LOCK_MINUTES = 15;
type Login = { id: number; passwordHash: string; tries: number; mustChange: boolean; expired: boolean };

/**
 * Checks a password. The try is counted before the check, so sending many guesses
 * at the same moment does not give more than five.
 */
export async function verifyPassword(kind: Kind, loginName: string, password: string): Promise<{ id: number; mustChange: boolean }> {
  const login = await one<Login>(pool, `
    UPDATE logins SET failed_attempts = CASE WHEN locked_until IS NULL THEN failed_attempts + 1 ELSE 1 END, locked_until = NULL
    WHERE kind = $1 AND login_name = $2 AND (locked_until IS NULL OR locked_until <= now())
    RETURNING id, password_hash AS "passwordHash", failed_attempts AS tries, must_change_password AS "mustChange",
              coalesce(one_time_expires_at <= now(), false) AS expired`, [kind, loginName]);
  if (!login) {
    const locked = await one<{ minutes: number }>(pool, `
      SELECT greatest(1, ceil(extract(epoch FROM locked_until - now()) / 60))::int AS minutes
      FROM logins WHERE kind = $1 AND login_name = $2 AND locked_until > now()`, [kind, loginName]);
    if (locked) throw tooMany(locked.minutes);
    await pretendToCheck(password);
    throw wrong();
  }
  if (login.tries <= TRIES && await checkPassword(password, login.passwordHash)) {
    if (login.mustChange && login.expired) {
      throw new ApiError(401, 'ONE_TIME_PASSWORD_EXPIRED', 'This one-time password is too old. Ask for a new one.');
    }
    await pool.query('UPDATE logins SET failed_attempts = 0, last_login_at = now() WHERE id = $1', [login.id]);
    return { id: login.id, mustChange: login.mustChange };
  }
  if (login.tries >= TRIES) {
    await pool.query(`UPDATE logins SET locked_until = coalesce(locked_until, now() + $2 * interval '1 minute') WHERE id = $1`, [login.id, LOCK_MINUTES]);
    throw tooMany(LOCK_MINUTES);
  }
  throw wrong(TRIES - login.tries);
}
const wrong = (left?: number) => new ApiError(401, 'WRONG_LOGIN', 'The ID or password is not correct.', left === undefined ? undefined : { triesLeft: left });
const tooMany = (minutes: number) => new ApiError(429, 'LOGIN_LOCKED', `Too many wrong passwords. Try again in ${minutes} minutes.`, { minutes });

/** Saves a new one-time password, logs the person out everywhere, and removes a login lock. */
export async function giveOneTimePassword(db: Db, loginId: number, hash: string): Promise<void> {
  await db.query(`UPDATE logins SET password_hash = $2, must_change_password = true, one_time_expires_at = now() + $3 * interval '1 hour', failed_attempts = 0, locked_until = NULL WHERE id = $1`, [loginId, hash, ONE_TIME_HOURS]);
  await endSessions(db, loginId);
}

/** Asks the logged-in person's own password again before something important. */
export async function confirmPassword(actor: { kind: Kind; loginName: string }, password: string): Promise<void> {
  try { await verifyPassword(actor.kind, actor.loginName, password); } catch (e) {
    if (e instanceof ApiError && e.code === 'WRONG_LOGIN') throw new ApiError(403, 'WRONG_PASSWORD', 'Your password is not correct.', e.details);
    throw e;
  }
}
