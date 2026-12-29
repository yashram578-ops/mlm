// Speed of the part 1 APIs with many saved records. Run: npm run test:api-speed
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';

const PW = 'Green-Mango-42', owner = new Browser();
ok(await owner.login('owner@example.test', process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW }));
await db.query(`insert into logins (kind, login_name, password_hash) select 'member', 'alm' || (2000000 + g), (select password_hash from logins where login_name = 'owner@example.test') from generate_series(1, 200000) g`);
await db.query(`insert into sessions (login_id, token_hash, expires_at) select id, sha256(login_name::bytea), now() + interval '30 days' from logins where kind = 'member'`);
await db.query(`insert into audit_log (admin_id, action, entity, entity_id) select 1, 'sample', 'test', g::text from generate_series(1, 300000) g`);
await db.query('analyze');

const get = (path: string) => () => owner.get(path);
for (const people of [1, 50]) {
  await measure('Who is logged in', 300, people, 3, get('/api/auth/me'));
  await measure('List of admins', 500, people, 3, get('/api/admin/admins'));
  await measure('Income settings with levels', 300, people, 3, get('/api/admin/plans/1'));
  await measure('Activity log', 500, people, 3, get('/api/admin/audit-log?entity=admin'));
}
await db.query(`insert into logins (kind, login_name, password_hash) select 'admin', 'load' || g, (select password_hash from logins where login_name = 'owner@example.test') from generate_series(1, 200) g`);
await db.query(`insert into admins (login_id, full_name, email, mobile) select id, 'Load', login_name, login_name from logins where login_name like 'load%'`);
let n = 0; const login = () => new Browser().login(`load${1 + n++ % 200}`, PW);
await measure('Log in', 1000, 1, 3, login); await measure('Log in', 1000, 50, 5, login);
await db.end();
