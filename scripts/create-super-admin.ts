// Creates the first super admin. Run: npm run admin:create -- "Full Name" email mobile
import { pool, transaction, one } from '../src/server/db.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '../src/server/password.ts';

const [name, email, mobile] = process.argv.slice(2);
if (!name || !email?.includes('@') || !/^[6-9]\d{9}$/.test(mobile ?? '')) {
  console.log('Use: npm run admin:create -- "Full Name" email mobile'); process.exit(1);
}
const password = newOneTimePassword(), hash = await hashPassword(password);
try {
  await transaction(async db => {
    await db.query('LOCK TABLE admins IN SHARE ROW EXCLUSIVE MODE');
    if (await one(db, 'SELECT 1 FROM admins WHERE is_super')) throw new Error('A super admin already exists. That person can create other admins.');
    const login = await one<{ id: number }>(db, `INSERT INTO logins (kind, login_name, password_hash, must_change_password, one_time_expires_at)
      VALUES ('admin', lower($1), $2, true, now() + $3 * interval '1 hour') RETURNING id`, [email, hash, ONE_TIME_HOURS]);
    await db.query('INSERT INTO admins (login_id, full_name, email, mobile, is_super) VALUES ($1, $2, lower($3), $4, true)', [login!.id, name, email, mobile]);
  });
  console.log(`\nSuper admin created.\nLogin: ${email.toLowerCase()}\nOne-time password: ${password}   (works for ${ONE_TIME_HOURS} hours)\n`);
} catch (e) { console.log(e instanceof Error ? e.message : e); process.exitCode = 1; }
await pool.end();
