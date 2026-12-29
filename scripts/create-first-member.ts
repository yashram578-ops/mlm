// Creates the first member, at the top of the tree. Run: npm run member:create-first
// It asks for the details here, so the PAN does not stay in the terminal's history.
import { createInterface } from 'node:readline/promises';
import { one, pool, transaction } from '../src/server/db.ts';
import { memberProblem, newLogin, personDetails, sealPan } from '../src/server/members.ts';
import { hashPassword, newOneTimePassword, ONE_TIME_HOURS } from '../src/server/password.ts';

const QUESTIONS = { fullName: 'Full name, as on the PAN card', dateOfBirth: 'Date of birth, for example 1980-12-31', mobile: '10-digit mobile number', pan: 'PAN' };
try {
  if (await one(pool, 'SELECT 1 FROM members')) throw new Error('The first member already exists. New people are added by members.');
  const ask = createInterface({ input: process.stdin }), lines = ask[Symbol.asyncIterator](), answers: Record<string, string> = {};
  for (const [field, text] of Object.entries(QUESTIONS)) { process.stdout.write(`${text}: `); answers[field] = (await lines.next()).value ?? ''; }
  ask.close();
  const checked = personDetails.safeParse(answers);
  if (!checked.success) throw new Error('\nNothing was saved.\n' + checked.error.issues.map(i => `- ${i.message}`).join('\n'));
  const { fullName, dateOfBirth, mobile, pan } = checked.data, sealed = sealPan(pan);
  const password = newOneTimePassword(), hash = await hashPassword(password);
  const code = await transaction(async db => {
    await db.query('LOCK TABLE members IN SHARE ROW EXCLUSIVE MODE');
    if (await one(db, 'SELECT 1 FROM members')) throw new Error('The first member already exists.');
    const place = await one<{ id: number }>(db, 'INSERT INTO tree_places DEFAULT VALUES RETURNING id');
    const login = await newLogin(db, hash);
    const made = await one<{ id: number }>(db, `INSERT INTO members (member_code, login_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, type, status, red_expires_on, green_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'green', 'active', current_date, now()) RETURNING id`, [login.code, login.loginId, place!.id, fullName, dateOfBirth, mobile, sealed.hash, sealed.encrypted, sealed.last4]);
    await db.query(`INSERT INTO audit_log (action, entity, entity_id, reason) VALUES ('first_member_created', 'member', $1, 'Created with the server command')`, [made!.id]);
    return login.code;
  });
  console.log(`\nThe first member is ready, as Green.\nMember ID: ${code}\nOne-time password: ${password}   (works for ${ONE_TIME_HOURS} hours)\n`);
} catch (e) { const shown = memberProblem(e); console.log(shown instanceof Error ? shown.message : shown); process.exitCode = 1; }
await pool.end();
