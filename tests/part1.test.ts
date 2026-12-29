import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Browser, db, ok, refused } from './client.ts';

const owner = new Browser(), OWNER = 'owner@example.test', PW = 'Green-Mango-42';
let staffId = 0, mobile = 9100000000;
const nextMobile = () => String(++mobile);
/** Creates an admin and logs in with a password of their own. */
async function newAdmin(email: string, access: string[], extra = {}) {
  const made = ok(await owner.post('/api/admin/admins', { fullName: 'Test Person', email, mobile: nextMobile(), access, password: PW, ...extra }));
  const b = new Browser(); ok(await b.login(email, made.oneTimePassword)); ok(await b.post('/api/auth/password', { newPassword: PW }));
  return { b, id: made.admin.id as number };
}
after(() => db.end());

before(async () => {
  const r = await owner.login('  OWNER@example.test ', process.env.OWNER_PASSWORD!);
  assert.equal(ok(r).mustChangePassword, true);
  assert.match(r.setCookie[0]!, /HttpOnly/i); assert.match(r.setCookie[0]!, /SameSite=lax/i);
});

test('a one-time password opens nothing until a new one is set', async () => {
  refused(await owner.get('/api/admin/admins'), 403, 'SET_NEW_PASSWORD');
  assert.equal(ok(await owner.get('/api/auth/me')).mustChangePassword, true);
});
test('weak passwords are refused', async () => {
  for (const newPassword of ['short', '1234567890', 'aaaaaaaaaaaa', 'password12', 'my-owner-key-1']) refused(await owner.post('/api/auth/password', { newPassword }), 400, 'WEAK_PASSWORD');
  refused(await owner.post('/api/auth/password', { newPassword: process.env.OWNER_PASSWORD }), 400, 'SAME_PASSWORD');
});
test('set own password, then the old one stops working', async () => {
  ok(await owner.post('/api/auth/password', { newPassword: PW }));
  refused(await new Browser().login(OWNER, process.env.OWNER_PASSWORD!), 401, 'WRONG_LOGIN');
  const me = ok(await owner.get('/api/auth/me')); assert.equal(me.isSuper, true); assert.equal(me.mustChangePassword, false);
});
test('nobody gets in without logging in', async () => {
  const b = new Browser();
  for (const path of ['/api/auth/me', '/api/admin/admins', '/api/admin/admins/1', '/api/admin/roles', '/api/admin/plans', '/api/admin/plans/1', '/api/admin/audit-log']) refused(await b.get(path), 401, 'LOGIN_NEEDED');
  b.cookies.set('almighty_session', 'made-up'); refused(await b.get('/api/auth/me'), 401, 'LOGIN_NEEDED');
});
test('an admin sees only the allowed modules', async () => {
  const { b, id } = await newAdmin('staff@example.test', ['retail_orders:edit']); staffId = id;
  assert.deepEqual(ok(await b.get('/api/auth/me')).access, ['retail_orders:edit', 'retail_orders:view']);
  for (const path of ['/api/admin/admins', '/api/admin/admins/1', '/api/admin/roles', '/api/admin/plans', '/api/admin/plans/1', '/api/admin/audit-log']) refused(await b.get(path), 403, 'NOT_ALLOWED');
  const all: [string, string, unknown][] = [['POST', '/api/admin/admins', {}], ['PATCH', `/api/admin/admins/${id}`, { fullName: 'Boss' }], ['PUT', `/api/admin/admins/${id}/access`, { access: ['payouts:approve'], password: PW }],
    ['POST', '/api/admin/admins/1/one-time-password', { password: PW }], ['POST', '/api/admin/roles', {}], ['PATCH', '/api/admin/roles/1', {}], ['DELETE', '/api/admin/roles/1', undefined],
    ['POST', '/api/admin/plans', {}], ['PATCH', '/api/admin/plans/1', { pairIncomePaise: 1 }], ['POST', '/api/admin/plans/1/activate', { password: PW }]];
  for (const [m, path, body] of all) refused(await b.send(m, path, body), 403, 'NOT_ALLOWED');
});
test('an admin who can view admins still cannot change them', async () => {
  const { b, id } = await newAdmin('viewer@example.test', ['admins:view']);
  assert.ok(ok(await b.get('/api/admin/admins')).admins.length >= 3); ok(await b.get('/api/admin/roles'));
  refused(await b.put(`/api/admin/admins/${id}/access`, { access: ['payouts:approve'], password: PW }), 403, 'NOT_ALLOWED');
});
test('creating an admin: own password, correct details, no duplicates', async () => {
  const good = { fullName: 'New Person', email: 'dup@example.test', mobile: nextMobile(), access: [], password: PW };
  refused(await owner.post('/api/admin/admins', { ...good, password: 'wrong' }), 403, 'WRONG_PASSWORD');
  for (const bad of [{ email: 'x' }, { mobile: '123' }, { fullName: ' ' }, { access: ['payouts:fly'] }, { access: ['constructor:view'] }, { extra: 1 }]) refused(await owner.post('/api/admin/admins', { ...good, ...bad }), 400, 'CHECK_DETAILS');
  ok(await owner.post('/api/admin/admins', good));
  refused(await owner.post('/api/admin/admins', { ...good, mobile: nextMobile() }), 409, 'ALREADY_ADMIN');
  refused(await owner.post('/api/admin/admins', { ...good, email: 'other@example.test' }), 409, 'ALREADY_ADMIN');
});
test('changed access works on the next click', async () => {
  const { b, id } = await newAdmin('access@example.test', []);
  refused(await b.get('/api/admin/plans'), 403, 'NOT_ALLOWED');
  ok(await owner.put(`/api/admin/admins/${id}/access`, { access: ['settings:view'], password: PW })); ok(await b.get('/api/admin/plans'));
  refused(await b.post('/api/admin/plans', {}), 403, 'NOT_ALLOWED');
  ok(await owner.put(`/api/admin/admins/${id}/access`, { access: [], password: PW })); refused(await b.get('/api/admin/plans'), 403, 'NOT_ALLOWED');
});
test('a switched-off admin is logged out at once', async () => {
  const { b, id } = await newAdmin('off@example.test', ['audit:view']); ok(await b.get('/api/admin/audit-log'));
  ok(await owner.patch(`/api/admin/admins/${id}`, { isActive: false }));
  refused(await b.get('/api/admin/audit-log'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login('off@example.test', PW), 403, 'ACCOUNT_BLOCKED');
  ok(await owner.patch(`/api/admin/admins/${id}`, { isActive: true })); ok(await new Browser().login('off@example.test', PW));
});
test('changing the email changes the login', async () => {
  const { id } = await newAdmin('before@example.test', []);
  ok(await owner.patch(`/api/admin/admins/${id}`, { email: 'After@example.test' }));
  ok(await new Browser().login('after@example.test', PW)); refused(await new Browser().login('before@example.test', PW), 401, 'WRONG_LOGIN');
  refused(await owner.patch(`/api/admin/admins/${id}`, { email: OWNER }), 409, 'ALREADY_ADMIN');
});
test('super admin protections', async () => {
  const me = ok(await owner.get('/api/admin/admins?search=owner')).admins[0];
  refused(await owner.patch(`/api/admin/admins/${me.id}`, { isActive: false }), 409, 'OWN_ACCOUNT');
  const { b, id } = await newAdmin('second@example.test', [], { isSuper: true });
  refused(await owner.put(`/api/admin/admins/${id}/access`, { access: [], password: PW }), 409, 'SUPER_ADMIN');
  const [x, y] = await Promise.all([b.patch(`/api/admin/admins/${me.id}`, { isActive: false }), owner.patch(`/api/admin/admins/${id}`, { isActive: false })]);
  const left = await db.query('select count(*)::int n from admins where is_super and is_active');
  assert.equal(left.rows[0].n, 1, `both super admins were turned off: ${x.status} ${y.status}`);
  await db.query('update admins set is_active = true where is_super');
  if ((await owner.get('/api/auth/me')).status !== 200) ok(await owner.login(OWNER, PW));
});
test('a new one-time password logs the admin out and expires', async () => {
  const { b, id } = await newAdmin('forgot@example.test', []);
  const { oneTimePassword } = ok(await owner.post(`/api/admin/admins/${id}/one-time-password`, { password: PW }));
  refused(await b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login('forgot@example.test', PW), 401, 'WRONG_LOGIN');
  await db.query(`update logins set one_time_expires_at = now() - interval '1 minute' where login_name = 'forgot@example.test'`);
  refused(await new Browser().login('forgot@example.test', oneTimePassword), 401, 'ONE_TIME_PASSWORD_EXPIRED');
});
test('login locks after 5 wrong passwords, even with 40 tries at once', async () => {
  await newAdmin('lock@example.test', []);
  const tries = await Promise.all(Array.from({ length: 40 }, () => new Browser().login('lock@example.test', 'wrong-password')));
  assert.equal(tries.filter(t => t.status === 401).length, 4); assert.equal(tries.filter(t => t.code === 'LOGIN_LOCKED').length, 36);
  refused(await new Browser().login('lock@example.test', PW), 429, 'LOGIN_LOCKED');
  await db.query(`update logins set locked_until = now() - interval '1 second' where login_name = 'lock@example.test'`);
  ok(await new Browser().login('lock@example.test', PW));
});
test('changing a password needs the old one and logs out other devices', async () => {
  const { b } = await newAdmin('change@example.test', []); const other = new Browser(); ok(await other.login('change@example.test', PW));
  refused(await b.post('/api/auth/password', { newPassword: 'Blue-Kite-7788' }), 400, 'CURRENT_PASSWORD_NEEDED');
  refused(await b.post('/api/auth/password', { currentPassword: 'nope', newPassword: 'Blue-Kite-7788' }), 403, 'WRONG_PASSWORD');
  ok(await b.post('/api/auth/password', { currentPassword: PW, newPassword: 'Blue-Kite-7788' }));
  ok(await b.get('/api/auth/me')); refused(await other.get('/api/auth/me'), 401, 'LOGIN_NEEDED');
});
test('logging out ends the login, and an idle admin is logged out', async () => {
  const { b } = await newAdmin('idle@example.test', []); const copy = new Browser(); copy.cookies = new Map(b.cookies);
  ok(await b.post('/api/auth/logout')); refused(await copy.get('/api/auth/me'), 401, 'LOGIN_NEEDED');
  ok(await b.login('idle@example.test', PW));
  await db.query(`update sessions set expires_at = now() - interval '1 second' where login_id = (select id from logins where login_name = 'idle@example.test')`);
  refused(await b.get('/api/auth/me'), 401, 'LOGIN_NEEDED');
});
test('language is saved', async () => {
  const r = await new Browser().post('/api/auth/language', { language: 'gu' }); assert.equal(ok(r).language, 'gu'); assert.match(r.setCookie[0]!, /^language=gu/);
  refused(await new Browser().post('/api/auth/language', { language: 'fr' }), 400, 'CHECK_DETAILS');
});
test('other websites and broken requests are refused', async () => {
  refused(await owner.send('POST', '/api/admin/roles', { name: 'Bad', access: [] }, { origin: 'https://evil.example' }), 403, 'WRONG_WEBSITE');
  refused(await owner.send('POST', '/api/admin/roles', 'name=Bad', { 'content-type': 'application/x-www-form-urlencoded' }), 415, 'JSON_NEEDED');
  refused(await owner.send('POST', '/api/admin/roles', '{bad'), 400, 'BAD_JSON');
  refused(await owner.send('POST', '/api/admin/roles', JSON.stringify({ name: 'x'.repeat(200_000), access: [] })), 413, 'TOO_LARGE');
  for (const id of ['0', 'abc', '99999999', "1'--"]) refused(await owner.get(`/api/admin/admins/${encodeURIComponent(id)}`), 404, 'NOT_FOUND');
});
test('roles can be added, changed and deleted', async () => {
  assert.equal(ok(await owner.get('/api/admin/roles')).roles.length, 4);
  const { role } = ok(await owner.post('/api/admin/roles', { name: 'Night staff', access: ['member_orders:edit'] }));
  assert.deepEqual(role.access, ['member_orders:edit', 'member_orders:view']);
  refused(await owner.post('/api/admin/roles', { name: 'Night staff', access: [] }), 409, 'NAME_USED');
  assert.deepEqual(ok(await owner.patch(`/api/admin/roles/${role.id}`, { access: ['kyc:view'] })).role.access, ['kyc:view']);
  ok(await owner.del(`/api/admin/roles/${role.id}`)); refused(await owner.del(`/api/admin/roles/${role.id}`), 404, 'NOT_FOUND');
});
test('all 17 modules are listed, and ready-made roles use only real permissions', async () => {
  const { modules } = ok(await owner.get('/api/admin/roles')); assert.equal(modules.length, 17);
  const all = new Set(modules.flatMap((m: any) => { assert.ok(m.actions, m.code); return m.actions.map((a: string) => `${m.code}:${a}`); }));
  for (const r of ok(await owner.get('/api/admin/roles')).roles) for (const a of r.access) assert.ok(all.has(a), a);
});
test('income settings: fill the draft, activate, then only a new version can change them', async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), day = (n: number) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
  const { plans } = ok(await owner.get('/api/admin/plans')); const id = plans[0].id; assert.equal(plans[0].status, 'draft');
  const { plan, missing } = ok(await owner.get(`/api/admin/plans/${id}`)); assert.equal(plan.levels.length, 11); assert.equal(plan.orangeMonthlyMinPaise, 100000); assert.ok(missing.includes('TDS rate'));
  refused(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW }), 400, 'VALUES_MISSING');
  refused(await owner.patch(`/api/admin/plans/${id}`, { orangeMinPaise: 899000 }), 400, 'CHECK_DETAILS');
  for (const bad of [{ pairIncomePaise: -1 }, { pairIncomePaise: 1.5 }, { pairIncomePaise: '1000' }, { status: 'active' }, { effectiveFrom: '2027-02-30' }, {}, { levels: [{ ...plan.levels[0], minPairs: 5 }] }]) refused(await owner.patch(`/api/admin/plans/${id}`, bad), 400, 'CHECK_DETAILS');
  const levels = plan.levels.map((l: any) => ({ ...l, commissionBp: l.commissionBp ?? 300, monthlyMinPaise: 200000 }));
  const filled = ok(await owner.patch(`/api/admin/plans/${id}`, { orangeMinPaise: 200000, weekClosesOn: 7, redValidDays: 15, orangeUpgradeDays: 30, tdsBp: 200, effectiveFrom: day(-1), levels }));
  assert.deepEqual(filled.missing, []);
  refused(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW }), 400, 'DATE_TOO_EARLY');
  ok(await owner.patch(`/api/admin/plans/${id}`, { effectiveFrom: today })); refused(await owner.post(`/api/admin/plans/${id}/activate`, { password: 'x' }), 403, 'WRONG_PASSWORD');
  assert.equal(ok(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW })).plan.status, 'active');
  refused(await owner.patch(`/api/admin/plans/${id}`, { sponsorIncomePaise: 60000 }), 409, 'ALREADY_ACTIVE');

  const drafts = await Promise.all([1, 2, 3].map(() => owner.post('/api/admin/plans', {})));
  assert.deepEqual(drafts.map(d => d.status).sort(), [200, 409, 409]);
  const next = drafts.find(d => d.status === 200)!.data.plan; assert.equal(next.levels.length, 11);
  ok(await owner.patch(`/api/admin/plans/${next.id}`, { sponsorIncomePaise: 60000 })); refused(await owner.post(`/api/admin/plans/${next.id}/activate`, { password: PW }), 400, 'DATE_TOO_EARLY');
  ok(await owner.patch(`/api/admin/plans/${next.id}`, { effectiveFrom: day(1) })); ok(await owner.post(`/api/admin/plans/${next.id}/activate`, { password: PW }));
  assert.equal(ok(await owner.get(`/api/admin/plans/${id}`)).plan.sponsorIncomePaise, 50000);   // the old version keeps ₹500
  assert.deepEqual(ok(await owner.get('/api/admin/plans')).plans.filter((x: any) => x.inUse).map((x: any) => x.id), [id]);
});
test('the activity log shows who did what, and never a password', async () => {
  await db.query(`insert into audit_log (action, entity) select 'sample', 'test' from generate_series(1, 60)`);   // enough for two pages
  const { entries, next } = ok(await owner.get('/api/admin/audit-log')); assert.equal(entries.length, 50); assert.ok(next);
  assert.ok(ok(await owner.get(`/api/admin/audit-log?before=${next}`)).entries.every((e: any) => e.id < next));
  const one = ok(await owner.get(`/api/admin/audit-log?entity=admin&entityId=${staffId}&action=admin_created`)).entries; assert.equal(one.length, 1); assert.equal(one[0].adminName, 'Test Owner');
  const all = await db.query('select audit_log::text t from audit_log'); const secrets = await db.query('select password_hash h from logins');
  for (const { t } of all.rows) { assert.ok(!t.includes(PW) && !/argon2/.test(t)); } assert.ok(secrets.rows.every(r => r.h.startsWith('argon2id$')));
});
