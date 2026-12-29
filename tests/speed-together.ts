// Many people doing different things at the same time, while the real worker counts the teams beside them. Made-up data, test database, pretend Razorpay.
// First: npm run test:load. Then: npm run test:together -- --no-build
// Each person taps, waits 3 to 7 seconds as a real person does, and taps again. At the end the money, the stock and the tree are checked.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { hashPassword } from '../src/server/password.ts';
import { Browser, db, ok, type Reply } from './client.ts';
import { payAt, sendMessage, startRazorpay, stopRazorpay } from './fake-razorpay.ts';
import { shopData } from './speed-data.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, T0 = performance.now(), say = (t: string) => console.log(`${t}: ${((performance.now() - T0) / 1000).toFixed(0)} s`);
async function inside(loginId: number): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; }
await startRazorpay();
const home = { house: '12 Rose Society', area: 'Bhadra', city: 'Ahmedabad', stateCode: '24', pincode: '382001' }, seller = { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' };
await shopData(q, seller);
const mail = `speed-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]);
await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed', $2, $2, true)`, [l.id, mail]); const admin = await inside(l.id);
ok(await admin.put('/api/admin/shop-settings', { seller, payment: { razorpay: true, upiQr: false }, deliveryRates: [{ stateCode: null, orderFromPaise: 0, chargePaise: 5000 }], ...((await q('select 1 from couriers')).length ? {} : { couriers: [{ name: 'Fast' }] }) }));
const MOST = 2000, any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!, n = (max: number) => 1 + Math.floor(Math.random() * max);
const people = (await q(`select id, login_id, member_code code from members where type = 'green' and status = 'active' order by random() limit ${MOST}`)) as { id: number; login_id: number; code: string }[];
const crowd: { id: number; code: string; b: Browser; product: number }[] = []; for (let i = 0; i < people.length; i += 100) crowd.push(...await Promise.all(people.slice(i, i + 100).map(async (m, j) => ({ id: m.id, code: m.code, b: await inside(m.login_id), product: 1 + (i + j) % 199 }))));
const PW = 'Green-Mango-42', hash = await hashPassword(PW); await q('update logins set password_hash = $1 where id = any($2)', [hash, people.map(p => p.login_id)]);
// Everybody who joins pays at once here, so the links always have an empty place.
await q(`create or replace function auto_pay_for_test() returns trigger language plpgsql as $$ begin new.type := 'orange'; new.orange_at := now(); new.upgrade_deadline := current_date; return new; end $$`); await q('create or replace trigger auto_pay before insert on members for each row execute function auto_pay_for_test()');
await q('delete from cart_items where member_id = any($1)', [people.map(p => p.id)]);                  // carts of an earlier run
const links: string[] = []; for (const c of crowd.slice(0, 300)) { const o = ok(await c.b.get('/api/member/add-options?side=R')); if (o.place) links.push(o.link.code); }
let k = Date.now() % 1e8; const L = (i: number) => String.fromCharCode(65 + Math.floor(i / 676) % 26, 65 + Math.floor(i / 26) % 26, 65 + i % 26);
const person = () => { k++; return { fullName: 'Speed Test', dateOfBirth: '1990-01-01', mobile: `8${String(k).padStart(9, '0')}`, pan: `${L(k)}P${String.fromCharCode(65 + Math.floor(k / 17576) % 26)}${String(k % 10000).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(k / 3) % 26)}` }; };

type One = (typeof crowd)[number]; type Times = Map<string, { limit: number; t: number[]; bad: Map<string, number> }>;
let times: Times = new Map(), joined = 0, paid = 0, line: [number, number][] = [];
/** One request with its time. */
async function tap(name: string, limit: number, work: () => Promise<Reply>): Promise<Reply> {
  const x = times.get(name) ?? { limit, t: [] as number[], bad: new Map<string, number>() }; times.set(name, x); const a = performance.now(), r = await work(); x.t.push(performance.now() - a); line.push([a, performance.now() - a]);
  if (r.status !== 200) x.bad.set(r.code ?? String(r.status), (x.bad.get(r.code ?? String(r.status)) ?? 0) + 1); return r;
}
const buy = async (p: One) => {
  if ((await tap('Put in cart', 800, () => p.b.put(`/api/cart/items/${p.product}`, { quantity: 1 }))).status !== 200) return; await wait(n(1500));
  if ((await tap('Checkout summary', 300, () => p.b.post('/api/checkout/preview', { address: home }))).status !== 200) return; await wait(n(1500));
  const o = await tap('Place an order', 3000, () => p.b.post('/api/orders', { requestId: randomUUID(), priceType: 'DP', totalPaise: 205000, address: home })); if (o.status !== 200) return; await wait(n(1500));
  const id = o.data.payment.razorpayOrderId, pay = payAt(id), r = await tap('Payment arrives', 800, async () => { const status = await sendMessage(id, pay); return { status, data: null, setCookie: [] }; }); if (r.status === 200) paid++;
  await sendMessage(id, pay);                        // Razorpay often sends the same message twice
};
const get = (name: string, limit: number, path: (p: One) => string, who = (p: One) => p.b) => (p: One) => tap(name, limit, () => who(p).get(path(p)));
/** How often of 100 taps. */
const todo: [number, (p: One) => Promise<unknown>][] = [
  [16, get('Home', 300, () => '/api/member/home')], [8, get('My tree', 500, () => '/api/member/tree')], [6, get('Team list', 500, () => '/api/member/team')], [5, get('My earnings', 300, () => '/api/member/earnings')], [4, get('My payouts', 300, () => '/api/member/payouts')], [4, get('My profile', 300, () => '/api/member/profile')], [7, get('My messages', 300, () => '/api/notifications')],
  [9, get('Shop home', 300, () => '/api/store/home')], [10, get('Product list', 500, () => `/api/store/products?sort=${any(['new', 'price_low', 'price_high'])}`)], [9, get('One product', 300, () => `/api/store/products/p-${n(200)}`)], [4, get('My orders', 500, () => '/api/orders')], [7, buy],
  [3, p => tap('Log in', 1000, () => new Browser().login(p.code, PW, 'member'))], [2, async () => { if ((await tap('Join with a link', 800, () => new Browser().post('/api/join', { code: any(links), requestId: randomUUID(), person: person(), agreed: true }))).status === 200) joined++; }],
  [2, get('Staff: member list', 500, () => '/api/admin/members', () => admin)], [2, get('Staff: orders', 500, () => '/api/admin/orders/member', () => admin)], [1, get('Staff: payouts', 500, () => '/api/admin/payouts', () => admin)], [1, get('Staff: dashboard', 1000, () => '/api/admin/dashboard', () => admin)],
];
const bag = todo.flatMap(([times, work]) => Array.from({ length: times }, () => work));
const old = (await q(`select (select count(*)::int from members) members, (select count(*)::int from orders where kind = 'member' and paid_at is not null) orders, (select sum(stock)::bigint from products) stock, (select count(*)::int from invoices) invoices`))[0]!;
const cleaner = setInterval(() => void q('delete from request_counts'), 200);      // the hourly limits are tested in other files
say(`${crowd.length} people are ready`);
/** Each person taps, waits 3 to 7 seconds, and taps again, for this many seconds. */
const use = async (count: number, seconds: number) => { const end = performance.now() + seconds * 1000; await Promise.all(crowd.slice(0, count).map(async p => { await wait(n(5000)); while (performance.now() < end) { await any(bag)(p); await wait(3000 + n(4000)); } })); };
// The first seconds after a start are always slower, so they are not measured. Then the worker starts, with all of its work at once.
await use(1000, 8); const worker = spawn(process.execPath, ['scripts/worker.ts'], { stdio: ['ignore', 'ignore', 'inherit'] });

for (const count of process.argv[2] ? [Number(process.argv[2])] : [1000, MOST]) {
  times = new Map(); line = []; const start = performance.now(), end = start + 25_000; await use(count, 25);
  const total = [...times.values()].reduce((s, x) => s + x.t.length, 0), wrong = [...times.values()].reduce((s, x) => s + [...x.bad.values()].reduce((a, b) => a + b, 0), 0);
  console.log(`\n${count} people using it together: ${total} taps, ${Math.round(total / (performance.now() - start) * 1000)} a second, ${wrong} errors`);
  // Second by second: does the work of the worker slow the website?
  const seconds = Array.from({ length: Math.ceil((end - start) / 1000) }, (_, s) => line.filter(([a]) => Math.floor((a - start) / 1000) === s).map(([, t]) => t).sort((a, b) => a - b)); console.log(`95% under, each second (ms): ${seconds.map(t => t.length ? t[Math.floor(t.length * .95)]!.toFixed(0) : '-').join(' ')}`);
  const [list] = await q(`select extract(epoch from now() - updated_at)::int ago from company_settings where key = 'team_list_updated_at'`), [beat] = await q(`select value from company_settings where key = 'worker'`); console.log(`the team list was finished ${((performance.now() - start) / 1000 - list.ago).toFixed(0)} s after the start; failing jobs: ${beat.value.failing.length}`);
  for (const [name, x] of times) { x.t.sort((a, b) => a - b); const slow = x.t[Math.floor(x.t.length * .95)]!; console.log(`${slow <= x.limit && !x.bad.size ? 'ok  ' : 'LOOK'} ${name.padEnd(20)} ${String(x.t.length).padStart(5)} times | usual ${x.t[x.t.length >> 1]!.toFixed(0).padStart(4)} ms | 95% under ${slow.toFixed(0).padStart(4)} ms | worst ${x.t.at(-1)!.toFixed(0).padStart(4)} | limit ${x.limit} ms${x.bad.size ? ` | errors ${JSON.stringify([...x.bad])}` : ''}`); }
}
clearInterval(cleaner); worker.kill(); await new Promise(r => worker.exitCode !== null || worker.signalCode ? r(0) : worker.once('exit', r)); await q('drop trigger auto_pay on members'); await q('drop function auto_pay_for_test()');

// Was everything saved exactly once?
const [now] = await q(`select (select count(*)::int from members) members, (select count(*)::int from orders where kind = 'member' and paid_at is not null) orders, (select sum(stock)::bigint from products) stock, (select count(*)::int from invoices) invoices,
  (select count(*)::int from (select 1 from tree_places where parent_id is not null group by parent_id, side having count(*) > 1) x) twice, (select count(*)::int from (select order_id from invoices group by 1 having count(*) > 1) x) "twoInvoices", (select count(*)::int from products where reserved < 0 or stock < reserved) wrong_stock`);
console.log(`\n${joined} people joined and ${paid} orders were paid, each payment message sent twice.`);
const check = (good: boolean, text: string) => { if (!good) process.exitCode = 1; console.log(`${good ? 'ok  ' : 'WRONG'} ${text}`); };
check(now.members - old.members === joined, `new members saved: ${now.members - old.members}`); check(now.twice === 0, 'no place in the tree is used twice'); check(now.orders - old.orders === paid, `orders paid: ${now.orders - old.orders}`);
check(now.invoices - old.invoices === paid && now.twoInvoices === 0, `one invoice for each order: ${now.invoices - old.invoices}`); check(old.stock - now.stock === paid && !now.wrong_stock, `pieces taken from the stock: ${old.stock - now.stock}`);
say('finished'); await stopRazorpay(); await db.end();
