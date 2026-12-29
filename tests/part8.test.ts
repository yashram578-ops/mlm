// Tries every API of the website with every kind of person. What must happen is read from docs/api-list.md, so the list and the code always agree.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { pool } from '../src/server/db.ts';
import { saveBackupDone, saveHeartbeat } from '../src/server/health.ts';
import { MODULE_ACTIONS } from '../src/server/permissions.ts';
import { Browser, db, refused, type Reply } from './client.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, API = process.env.API!;
type Api = { method: string; path: string; who: string };
/** Every address of the list. Where the permission depends on the kind, each kind is its own line here. */
const KINDS: Record<string, [string, string][]> = {
  'GET /api/admin/orders/*': [['retail', 'retail_orders:view'], ['member', 'member_orders:view']],
  'GET /api/admin/orders/*/*': [['retail/999999999', 'retail_orders:view'], ['member/999999999', 'member_orders:view']],
  'PATCH /api/admin/orders/*/*': [['retail/999999999', 'retail_orders:edit'], ['member/999999999', 'member_orders:edit']],
  'POST /api/admin/orders/*/*/payment': [['retail/999999999/payment', 'retail_orders:confirm_payment'], ['member/999999999/payment', 'member_orders:confirm_payment']],
  'GET /api/admin/reports/*': [...['sales', 'income', 'income-details', 'members', 'transactions'].map((r): [string, string] => [r, 'reports:view']), ['gst', 'invoices:view'], ['tds', 'invoices:view'], ['sales?format=csv', 'reports:export'], ['tds?format=csv', 'invoices:export']],
  'GET /api/admin/content/*': [...['pages', 'banners', 'news', 'blogs', 'newsletters', 'subscribers', 'gallery', 'faqs', 'reviews', 'company', 'messages', 'sent-messages'].map((k): [string, string] => [k, 'cms:view']), ['topics', 'support:view'], ['announcements', 'Super admin']],
  'POST /api/admin/content/*': [...['pages', 'banners', 'news', 'blogs', 'newsletters', 'gallery', 'faqs'].map((k): [string, string] => [k, 'cms:create']), ['topics', 'support:edit'], ['announcements', 'Super admin']],
  'PATCH /api/admin/content/*/*': [...['pages', 'news', 'blogs', 'newsletters', 'gallery', 'faqs', 'company', 'messages'].map((k): [string, string] => [`${k}/999999999`, 'cms:edit']), ['reviews/999999999', 'cms:approve'], ['topics/999999999', 'support:edit'], ['announcements/999999999', 'Super admin']],
  'DELETE /api/admin/content/*/*': [...['pages', 'news', 'blogs', 'newsletters', 'subscribers', 'gallery', 'faqs', 'reviews'].map((k): [string, string] => [`${k}/999999999`, 'cms:delete']), ['announcements/999999999', 'Super admin']],
  'POST /api/admin/catalogue/*': [['categories', 'products:create'], ['brands', 'products:create']], 'PATCH /api/admin/catalogue/*/*': [['brands/999999999', 'products:edit']],
  'GET /api/member/papers/*': [['welcome-letter', 'Member']], 'POST /api/admin/refunds/*/*': [['return/999999999', 'returns:approve']],
};
const star = (path: string) => path.replace(/\[[^\]]+\]|:[a-zA-Z]+/g, '*');
const written = [...readFileSync('docs/api-list.md', 'utf8').matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `(\/api\/[^`]+)` \| [^|]+ \| ([^|]+) \|/gm)].map(m => ({ method: m[1]!, path: star(m[2]!), who: m[3]!.trim() }));
const coded = globSync('src/app/api/**/route.ts').flatMap(f => [...readFileSync(f, 'utf8').matchAll(/^export const (GET|POST|PUT|PATCH|DELETE) =/gm)].map(m => `${m[1]} ${star(f.replaceAll('\\', '/').replace('src/app', '').replace('/route.ts', ''))}`));
const apis: Api[] = written.flatMap(a => {
  const kinds = KINDS[`${a.method} ${a.path}`]; if (kinds) return kinds.map(([rest, who]) => ({ method: a.method, path: a.path.slice(0, a.path.indexOf('*')) + rest, who }));
  return [{ method: a.method, path: a.path.replaceAll('*', '999999999'), who: a.who.match(/^`([a-z_]+:[a-z_]+)`$/)?.[1] ?? a.who }];
});
const send = (b: Browser, a: Api, headers = {}) => b.send(a.method, a.path, a.method === 'GET' || a.method === 'DELETE' ? undefined : {}, headers);
const name = (a: Api) => `${a.method} ${a.path} (${a.who})`, isPermission = (who: string) => /^[a-z_]+:[a-z_]+$/.test(who);
/** Runs all of them and shows every wrong one together. */
async function all(list: Api[], b: Browser | ((a: Api) => Browser), good: (r: Reply, a: Api) => boolean, headers = {}) {
  assert.ok(list.length); const wrong: string[] = [];
  for (const a of list) { const r = await send(b instanceof Browser ? b : b(a), a, headers); if (!good(r, a)) wrong.push(`${name(a)} answered ${r.status} ${r.code ?? ''}`); }
  assert.deepEqual(wrong, []);
}
const code = (status: number, c: string) => (r: Reply) => r.status === status && r.code === c;

async function inside(loginId: number, switchAdmin: number | null = null) { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at, switch_admin_id) values ($1, sha256($2::text::bytea), now() + interval '1 day', $3)`, [loginId, token, switchAdmin]); b.cookies.set('almighty_session', token); return b; }
const login = async (kind: string, change = false) => (await q(`insert into logins (kind, login_name, password_hash, must_change_password) values ($1, $2, 'x', $3) returning id`, [kind, `p8-${randomUUID()}`, change]))[0].id as number;
let mobile = 8700000000;
async function admin(access: string[], o: { isSuper?: boolean; change?: boolean } = {}) {
  const l = await login('admin', o.change), [a] = await q('insert into admins (login_id, full_name, email, mobile, is_super) values ($1, $2, $3, $4, $5) returning id', [l, 'Part Eight', `p8-${randomUUID()}@example.test`, String(++mobile), o.isSuper ?? false]);
  for (const p of access) await q('insert into admin_permissions (admin_id, module_code, action, granted_by) values ($1, $2, $3, 1)', [a.id, ...p.split(':')]);
  return { b: await inside(l), id: a.id as number };
}
const EVERY = Object.entries(MODULE_ACTIONS).flatMap(([m, list]) => list.map(x => `${m}:${x}`));
let guest: Browser, customer: Browser, red: Browser, green: Browser, greenLogin: number, nobody: Browser, everything: Browser, changing: Browser, owner: { b: Browser; id: number };

before(async () => {
  if (!(await q(`select 1 from plan_versions where status = 'active'`)).length) { await q(`update plan_versions set orange_min_paise = 200000, week_closes_on = 7, red_valid_days = 15, orange_upgrade_days = 30, tds_bp = 200, effective_from = '2020-01-01'`); await q(`update plan_versions set status = 'active'`); }
  guest = new Browser(); const c = await login('customer'); await q(`insert into customers (login_id, full_name, mobile) values ($1, 'Part Eight', $2)`, [c, String(++mobile)]); customer = await inside(c);
  const person = async (type: string) => {
    let [free] = await q(`select n.parent, n.on_side side from tree_places t, unnest(array['L', 'R']) s, nearest_empty_place(t.id, s) n where t.parent_id is null limit 1`);
    const l = await login('member'), [p] = await q('insert into tree_places (parent_id, side) values ($1, $2) returning id', [free?.parent ?? null, free?.side ?? null]), [first] = await q('select id from members order by id limit 1');
    await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, type, status, red_expires_on, green_at) values ($1, $2, $3, $4, 'Part Eight', '1990-01-01', $5, $6, '\\x00', '234K', $7, $8, '2099-01-01', $9)`,
      [`ALM${8800000 + l}`, l, first?.id ?? null, p.id, String(++mobile), `p8-${l}`, type, type === 'red' ? 'pending' : 'active', type === 'green' ? new Date() : null]);
    return l;
  };
  greenLogin = await person('green'); green = await inside(greenLogin); red = await inside(await person('red'));
  nobody = (await admin([])).b; everything = (await admin(EVERY)).b; changing = (await admin(EVERY, { change: true })).b; owner = await admin([], { isSuper: true });
});
after(async () => { await db.end(); await pool.end(); });

test('the API list and the code have the same APIs', () => {
  assert.deepEqual(written.map(a => `${a.method} ${a.path}`).sort(), [...coded].sort()); assert.equal(written.length, 116);
  assert.deepEqual([...new Set(apis.map(a => a.who).filter(w => !isPermission(w)))].sort(), ['Customer', 'Customer, Member', 'Customer, Member, `invoices:view`', 'Everyone', 'Everyone for product photos', 'Green, Orange', 'Logged in', 'Logged in, by purpose', 'Member', 'Monitoring', 'Razorpay', 'Super admin']);
});
const OPEN = ['Everyone', 'Everyone for product photos', 'Monitoring', 'Razorpay'], closed = apis.filter(a => !OPEN.includes(a.who)), staff = apis.filter(a => isPermission(a.who) || a.who === 'Super admin');
test('without logging in, only the open APIs answer', async () => {
  await all(closed, guest, code(401, 'LOGIN_NEEDED')); const made = new Browser(); made.cookies.set('almighty_session', 'made-up'); await all(closed, made, code(401, 'LOGIN_NEEDED'));
  assert.deepEqual(apis.filter(a => OPEN.includes(a.who)).map(a => `${a.method} ${a.path}`).sort(), ['GET /api/files/999999999', 'GET /api/health', 'GET /api/join/999999999', 'GET /api/pincodes/999999999', 'GET /api/store/content/999999999', 'GET /api/store/home', 'GET /api/store/products', 'GET /api/store/products/999999999',
    'POST /api/auth/language', 'POST /api/auth/login', 'POST /api/join', 'POST /api/store/newsletter', 'POST /api/store/register', 'POST /api/webhooks/razorpay']);
});
test('customers and members open no staff API', async () => { assert.ok(staff.length > 80); assert.ok(staff.every(a => a.path.startsWith('/api/admin/')) && apis.every(a => !a.path.startsWith('/api/admin/') || staff.includes(a))); for (const b of [customer, red, green]) await all(staff, b, code(403, 'NOT_ALLOWED')); });
test('members, customers and staff do not open the APIs of each other', async () => {
  const of = (...who: string[]) => apis.filter(a => who.includes(a.who)), no = code(403, 'NOT_ALLOWED');
  await all(of('Member', 'Green, Orange'), customer, no); await all(of('Customer'), green, no); await all(of('Member', 'Green, Orange', 'Customer', 'Customer, Member'), everything, no); await all(of('Green, Orange'), red, code(403, 'PAY_FIRST'));
});
test('an admin without access opens nothing, and only the super admin opens the most important ones', async () => { await all(staff, nobody, code(403, 'NOT_ALLOWED')); await all(staff.filter(a => a.who === 'Super admin'), everything, code(403, 'NOT_ALLOWED')); });
test('every permission opens its own APIs, and nothing else does', async () => {
  const mine = staff.filter(a => isPermission(a.who)), unused = EVERY.filter(p => !mine.some(a => a.who === p)); assert.deepEqual(unused, []);
  for (const p of EVERY) {
    const list = mine.filter(a => a.who === p), extra = p.endsWith(':export') ? [p.replace('export', 'view')] : [];
    await all(list, (await admin(EVERY.filter(x => x !== p))).b, code(403, 'NOT_ALLOWED'));      // everything but this one
    await all(list, (await admin([p, ...extra])).b, r => r.status < 500 && r.code !== 'NOT_ALLOWED' && r.status !== 401);
  }
});
test('with a one-time password nothing opens, for every API', async () => { const free = ['GET /api/auth/me', 'POST /api/auth/password', 'POST /api/auth/logout']; await all(closed.filter(a => !free.includes(`${a.method} ${a.path}`)), changing, code(403, 'SET_NEW_PASSWORD')); });
test('an admin in a member\'s panel changes nothing, for every API', async () => {
  const b = await inside(greenLogin, owner.id), free = ['/api/auth/language', '/api/auth/login', '/api/auth/logout', '/api/checkout/preview'];
  await all(apis.filter(a => a.method !== 'GET' && !free.includes(a.path) && !staff.includes(a) && a.who !== 'Customer'), b, code(403, 'VIEW_ONLY')); await all(staff, b, code(403, 'NOT_ALLOWED'));
});
test('another website can change nothing, for every API', async () => {
  const list = apis.filter(a => a.method !== 'GET'); await all(list, owner.b, code(403, 'WRONG_WEBSITE'), { origin: 'https://other.example' }); await all(list, owner.b, code(403, 'WRONG_WEBSITE'), { 'sec-fetch-site': 'cross-site' });
});
test('strange details never break an API', async () => {
  const strange = ["'; DROP TABLE members; --", { $gt: '' }, [[[]]], null, -1, 1e308, '\u0000', '\ud800', { en: 'a\u0000' }, { en: 'half \ud800' }, '😀'.repeat(50)], people = (a: Api) => a.who === 'Customer' ? customer : a.path.startsWith('/api/admin') ? owner.b : green;
  const fine = (r: Reply) => r.status < 500, skip = ['/api/auth/logout', '/api/auth/login', '/api/store/register', '/api/join'], wrong: string[] = [];
  const list = apis.filter(x => !skip.includes(x.path) && x.path !== '/api/health');
  await Promise.all(Array.from({ length: 6 }, async () => { for (let a = list.pop(); a; a = list.pop()) for (const s of strange) {
    const text = encodeURIComponent((typeof s === 'string' ? s : JSON.stringify(s)).toWellFormed()), path = a.path.includes('?') ? a.path : `${a.path}?search=${text}&before=${text}&from=${text}`;
    const body = { id: s, name: s, search: s, items: s, password: s, reason: s, quantity: s, title: s, payBy: s, value: s };
    const tries: [string, unknown][] = a.method === 'GET' || a.method === 'DELETE' ? [[path, undefined], [a.path.replace('999999999', text), undefined]] : [[a.path, body], [a.path, s]];
    for (const [p, b] of tries) { const r = await people(a).send(a.method, p, b === undefined ? undefined : JSON.stringify(b)); if (!fine(r)) wrong.push(`${name(a)} with ${JSON.stringify(s)}: ${r.status}`); }
  } }));
  assert.deepEqual(wrong, []); assert.ok((await q('select count(*)::int n from members'))[0].n > 0);
});
test('every answer has the safety headers', async () => {
  for (const path of ['/api/store/home', '/api/auth/me', '/api/admin/admins', '/nothing-here']) {
    const h = (await fetch(API + path)).headers; assert.equal(h.get('x-content-type-options'), 'nosniff'); assert.equal(h.get('x-frame-options'), 'DENY'); assert.match(h.get('strict-transport-security')!, /max-age=31536000/); assert.match(h.get('permissions-policy')!, /camera=\(\)/); assert.equal(h.get('x-powered-by'), null);
    if (path.startsWith('/api')) { assert.match(h.get('content-security-policy')!, /default-src 'none'/); assert.equal(h.get('cache-control'), 'no-store'); }
  }
});
test('health: says what is wrong, and is well when the worker runs and the backup is new', async () => {
  // How full the disk of this computer is does not matter for the test.
  const look = async (all = '') => { const r = await guest.get(`/api/health${all}`); return { status: r.status, problems: (r.data.problems as string[]).filter(p => p !== 'disk_almost_full') }; }, fresh = () => wait(1100);   // the answer is kept for 1 second
  await q(`delete from company_settings where key in ('worker', 'backup')`); await q(`update jobs set done_at = now() where done_at is null`); await fresh();
  assert.deepEqual(await look(), { status: 200, problems: ['worker_stopped', 'backup_old'] }); assert.equal((await look('?check=all')).status, 503);
  await saveHeartbeat(['count the teams']); await saveBackupDone(pool, { name: 'x', bytes: 1, missing: 2 }); const [job] = await q(`insert into jobs (kind, created_at) values ('nothing', now() - interval '2 hours') returning id`); await fresh();
  assert.deepEqual((await look()).problems, ['worker_job_failing', 'work_waiting', 'files_missing']); await saveBackupDone(pool, { name: 'x', bytes: 1, missing: 0 });
  await q('delete from jobs where id = $1', [job.id]); await q(`delete from company_settings where key = 'worker'`);
  // The real worker, as its own program.
  const worker = spawn(process.execPath, ['scripts/worker.ts'], { stdio: ['ignore', 'ignore', 'inherit'] });
  try { for (let i = 0; !(await q(`select 1 from company_settings where key = 'worker'`)).length; i++) { assert.ok(i < 100, 'the worker did not start'); await wait(100); } await fresh(); assert.deepEqual((await look()).problems, []); }
  finally { worker.kill(); await new Promise(r => worker.once('exit', r)); }
  refused(await guest.get('/api/health?check=some'), 400, 'CHECK_DETAILS');
});
