// The pages of the admin panel: who may open which page, and what each person sees there.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { Browser, db, ok } from './client.ts';

const API = process.env.API!, PW = 'Green-Mango-42', q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
let n = 0;

/** An admin who is already logged in. Made in the database, so this test needs nothing from the other tests. */
async function staff(o: { isSuper?: boolean; access?: string[]; oneTime?: boolean } = {}): Promise<{ b: Browser; email: string }> {
  const email = `pages${randomUUID().slice(0, 8)}@example.test`, token = randomUUID(), b = new Browser();
  const [l] = await q(`insert into logins (kind, login_name, password_hash, must_change_password) values ('admin', $1, 'x', $2) returning id`, [email, !!o.oneTime]);
  const [a] = await q('insert into admins (login_id, full_name, email, mobile, is_super) values ($1, $2, $3, $4, $5) returning id', [l.id, 'Page Tester', email, String(8400000000 + Math.floor(Math.random() * 1e8) + n++), !!o.isSuper]);
  for (const p of o.access ?? []) { const [module, action] = p.split(':'); await q('insert into admin_permissions (admin_id, module_code, action, granted_by) values ($1, $2, $3, $1)', [a.id, module, action]); }
  await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [l.id, token]);
  b.cookies.set('almighty_session', token); return { b, email };
}
/** Opens a page like a browser, but stays where it is when the server sends it to another page. */
async function page(path: string, b = new Browser()) {
  const res = await fetch(API + path, { redirect: 'manual', headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
  return { status: res.status, to: res.headers.get('location')?.replace(/^https?:\/\/[^/]+/, '') ?? null, html: await res.text() };
}
const sentTo = async (path: string, to: string, b?: Browser) => { const p = await page(path, b); assert.deepEqual([p.status, p.to], [307, to], path); };

after(async () => { await db.end(); });

test('without a login only the login page opens', async () => {
  await sentTo('/admin', '/admin/login'); await sentTo('/admin/set-password', '/admin/login');
  const p = await page('/admin/login'); assert.equal(p.status, 200); assert.match(p.html, /Staff login/); assert.match(p.html, /noindex/);
  assert.match((await page('/admin/login?quiet')).html, /You were logged out/); assert.doesNotMatch(p.html, /You were logged out/);
});

test('with a one-time password only "Set your own password" opens, and after that the dashboard', async () => {
  const { b, email } = await staff({ isSuper: true, oneTime: true });
  await sentTo('/admin', '/admin/set-password', b); assert.match((await page('/admin/set-password', b)).html, /Set your own password/);
  ok(await b.post('/api/auth/password', { newPassword: PW })); await sentTo('/admin/set-password', '/admin', b); await sentTo('/admin/login', '/admin', b);
  assert.match((await page('/admin', b)).html, /Dashboard/);
  const again = new Browser(); assert.equal(ok(await again.login(email, PW)).mustChangePassword, false); assert.equal((await page('/admin', again)).status, 200);
});

test('staff see only the menu of their own access', async () => {
  const { b } = await staff({ access: ['dashboard:view', 'kyc:view'] }), { html } = await page('/admin', b);
  assert.match(html, /KYC Approval/); for (const hidden of ['Retail Orders', 'Payouts', 'MLM Members']) assert.doesNotMatch(html, new RegExp(`>${hidden}<`));
  const none = await page('/admin', (await staff()).b); assert.equal(none.status, 200); assert.doesNotMatch(none.html, /KYC Approval/);
});

test('a logout closes the panel, and a customer never gets in', async () => {
  const { b } = await staff({ isSuper: true }); assert.equal((await page('/admin', b)).status, 200); const old = new Browser(); old.cookies = new Map(b.cookies);
  ok(await b.post('/api/auth/logout')); await sentTo('/admin', '/admin/login', old);
  const buyer = new Browser(); ok(await buyer.post('/api/store/register', { fullName: 'Page Buyer', mobile: String(8300000000 + Math.floor(Math.random() * 1e8)), password: PW })); await sentTo('/admin', '/admin/login', buyer);
});
