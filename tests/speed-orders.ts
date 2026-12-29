// Speed of the part 4 APIs with 10 lakh members and 10 lakh orders (made-up data, test database, pretend Razorpay).
// First: npm run test:load. Then: npm run test:order-speed -- --no-build
import { randomUUID } from 'node:crypto';
import { Browser, db, ok } from './client.ts';
import { payAt, sendMessage, startRazorpay, stopRazorpay } from './fake-razorpay.ts';
import { measure } from './measure.ts';
import { shopData } from './speed-data.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, start = performance.now(), say = (t: string) => console.log(`${t}: ${((performance.now() - start) / 1000).toFixed(0)} s`);
async function inside(loginId: number): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; }
await startRazorpay();
const N = (await q('select max(id) n from members where id <= 1000000'))[0].n as number, home = { house: '12 Rose Society', area: 'Bhadra', city: 'Ahmedabad', stateCode: '24', pincode: '382001' }, seller = { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' };

await shopData(q, seller);
await q('delete from request_counts');
const mail = `speed-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]);
await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed', $2, $2, true)`, [l.id, mail]); const admin = await inside(l.id);
const courier = await q(`select 1 from couriers`); ok(await admin.put('/api/admin/shop-settings', { seller, payment: { razorpay: true, upiQr: false }, deliveryRates: [{ stateCode: null, orderFromPaise: 0, chargePaise: 5000 }], ...(courier.length ? {} : { couriers: [{ name: 'Fast' }] }) }));
const orange = await Promise.all((await q(`select id, login_id from members where type = 'orange' and status = 'active' order by random() limit 300`)).map(async m => ({ id: m.id as number, b: await inside(m.login_id) })));
const reds = await Promise.all((await q(`select id, login_id from members where type = 'red' and status = 'pending' order by random() limit 500`)).map(async m => ({ id: m.id as number, b: await inside(m.login_id) })));
say('ready');

const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!, n = (max: number) => 1 + Math.floor(Math.random() * max), product = () => n(199);
await Promise.all(orange.map(m => m.b.put(`/api/cart/items/${product()}`, { quantity: 1 })));
const mine = new Map(await Promise.all(orange.map(async m => [m.id, (ok(await m.b.get('/api/orders')).orders as any[]).map(o => o.id as number)] as const))), withOrders = orange.filter(m => mine.get(m.id)!.length);
const shipped = (await q(`select id from orders where kind = 'member' and ship_to ? 'house' limit 500`)).map(o => o.id as number), old = (await q(`select (created_at at time zone 'Asia/Kolkata')::date::text d from orders where id = 300000`))[0].d as string, code = async () => (await q('select member_code c from members where id = $1', [n(N)]))[0].c;
const codes = await Promise.all(Array.from({ length: 100 }, code));
const invoice = async () => { const r = await fetch(`${process.env.API}/api/orders/${any(shipped)}/invoice`, { headers: { cookie: [...admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }); await r.arrayBuffer(); return { status: r.status }; };
const views: [string, number, () => Promise<any>][] = [
  ['My orders', 500, () => any(orange).b.get('/api/orders')],
  ['One order', 300, () => { const m = any(withOrders); return m.b.get(`/api/orders/${any(mine.get(m.id)!)}`); }],
  ['Checkout summary', 300, () => any(orange).b.post('/api/checkout/preview', { address: home })],
  ['Staff: newest member orders', 500, () => admin.get('/api/admin/orders/member')],
  ['Staff: retail, only Confirmed (few)', 500, () => admin.get('/api/admin/orders/retail?status=confirmed')],
  ['Staff: a status nobody has', 500, () => admin.get('/api/admin/orders/member?status=shipped')],
  ['Staff: not paid', 500, () => admin.get('/api/admin/orders/member?payment=unpaid')],
  ['Staff: one old day', 500, () => admin.get(`/api/admin/orders/member?from=${old}&to=${old}`)],
  ['Staff: joining orders on an old day', 500, () => admin.get(`/api/admin/orders/member?purpose=joining&from=${old}&to=${old}`)],
  ['Staff: all joining orders', 500, () => admin.get('/api/admin/orders/member?purpose=joining')],
  ['Staff: search a member ID', 500, () => admin.get(`/api/admin/orders/member?search=${any(codes)}`)],
  ['Staff: search a mobile', 500, () => admin.get(`/api/admin/orders/retail?search=${7000000000 + n(100000)}`)],
  ['Staff: search an order number', 500, () => admin.get(`/api/admin/orders/member?search=O${n(N)}`)],
  ['Staff: one order', 300, () => admin.get(`/api/admin/orders/member/${1 + 4 * n(N / 4 - 1)}`)],
  ['Invoice list', 500, () => admin.get('/api/admin/invoices')],
  ['Invoice list, one old day', 500, () => admin.get(`/api/admin/invoices?from=${old}&to=${old}`)],
  ['Invoice list, only retail', 500, () => admin.get('/api/admin/invoices?kind=retail')],
  ['Invoice to print', 500, invoice],
  ['Returns and refunds', 500, () => admin.get('/api/admin/returns?list=refund_due')],
];
for (const people of [1, 50]) for (const [name, limit, work] of views) await measure(name, limit, people, people === 1 ? .2 : .8, work);

const cleaner = setInterval(() => void q('delete from request_counts'), 200);           // the hourly limits are not part of this test
const waiting: string[] = [];
let next = 0;
/** 300 members take turns, so everybody has one order at a time. */
const place = async () => { const m = orange[next++ % orange.length]!; const r = await m.b.post('/api/orders', { requestId: randomUUID(), priceType: 'MRP', totalPaise: 305000, address: home }); if (r.status === 200) waiting.push(r.data.payment.razorpayOrderId); return r; };
await q(`update cart_items set quantity = 1 where member_id = any($1)`, [orange.map(m => m.id)]);
/** Does each piece of work once, 50 at the same moment. */
async function each<T>(name: string, limit: number, todo: T[], work: (x: T) => Promise<boolean>) {
  const t: number[] = [], list = [...todo], from = performance.now(); let bad = 0;
  await Promise.all(Array.from({ length: 50 }, async () => { while (list.length) { const x = list.pop()!, a = performance.now(); if (!await work(x)) bad++; t.push(performance.now() - a); } }));
  t.sort((a, b) => a - b); const slow = t[Math.floor(t.length * .95)]!; console.log(`${slow <= limit && !bad ? 'ok  ' : 'LOOK'} ${name.padEnd(36)}  50 together | ${Math.round(t.length / (performance.now() - from) * 1000)}/s | usual ${t[t.length >> 1]!.toFixed(0)} ms | 95% under ${slow.toFixed(0)} ms | worst ${t.at(-1)!.toFixed(0)} | limit ${limit} ms | errors ${bad} of ${t.length}`);
}
const placeAll = async (work: () => Promise<any>, count: number) => { const list = Array.from({ length: count }); await Promise.all(Array.from({ length: 20 }, async () => { while (list.length) { list.pop(); ok(await work()); } })); };
const payAll = (name: string, ids: string[]) => each(name, 800, ids, async id => await sendMessage(id, payAt(id)) === 200);
await each('Place an order', 3000, orange, async () => (await place()).status === 200);
await payAll('Payment arrives, different products', [...waiting]);
let r = 0; const placeRed = async () => { const m = reds[r++]!; ok(await m.b.put('/api/cart/items/200', { quantity: 1 })); const o = await m.b.post('/api/orders', { requestId: randomUUID(), priceType: 'MRP', totalPaise: 904000, address: home }); if (o.status === 200) waiting.push(o.data.payment.razorpayOrderId); return o; };
waiting.length = 0; await placeAll(placeRed, reds.length); await payAll('Red to Green, all the SAME product', [...waiting]);
const [x] = await q(`select (select count(*)::int from members where id = any($1) and type = 'green') green, (select reserved from products where id = 200) held, (select count(*)::int from team_events where member_id = any($1) and kind = 'green') events`, [reds.map(m => m.id)]); console.log(`${reds.length} Red people paid: ${x.green} Green, ${x.events} records, ${x.held} pieces still held`);
clearInterval(cleaner); say('finished'); await stopRazorpay(); await db.end();
