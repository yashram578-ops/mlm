import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { blockExpiredReds } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { taxLine } from '../src/server/invoices.ts';
import { checkWaitingPayments, closeLateOrders } from '../src/server/payments.ts';
import { periodOf } from '../src/server/periods.ts';
import { Browser, db, ok, refused, type Reply } from './client.ts';
import { payAt, razorpay, sendMessage, startRazorpay, stopRazorpay } from './fake-razorpay.ts';

const PW = 'Green-Mango-42', owner = new Browser(), OWNER = 'owner@example.test', API = process.env.API!;
let n = 0, mobile = 9700000000, categoryId = 0, courierId = 0;
const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
const nextMobile = () => String(++mobile), nextPan = () => `${String.fromCharCode(65 + Math.floor(n / 676) % 26, 65 + Math.floor(n / 26) % 26, 65 + n % 26)}PO${1000 + ++n}Q`;
const home = { house: '12 Rose Society', area: 'Bhadra', city: 'Ahmedabad', stateCode: '24', pincode: '382001' }, far = { ...home, city: 'Mumbai', stateCode: '27', pincode: '400001' };

async function inside(loginId: number): Promise<Browser> {
  const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b;
}
async function admin(access: string[]) {
  const made = ok(await owner.post('/api/admin/admins', { fullName: 'Order Staff', email: `order${++n}@example.test`, mobile: nextMobile(), access, password: PW }));
  await q('update logins set must_change_password = false where id = $1', [made.admin.loginId]); return { b: await inside(made.admin.loginId), id: made.admin.id as number };
}
async function customer() { const b = new Browser(), phone = nextMobile(); ok(await b.post('/api/store/register', { fullName: 'Neha Desai', mobile: phone, password: PW })); return { b, phone, id: (await q('select id from customers where mobile = $1', [phone]))[0].id as number }; }
type Member = { b: Browser; id: number; code: string; loginId: number };
const row = async (m: { id: number }) => (await q('select * from members where id = $1', [m.id]))[0];
let top: Member;
/** A new Red person, added through the real API by a Green member who has an empty place. */
async function red(by = top): Promise<Member> {
  for (const side of ['L', 'R']) {
    const { place } = ok(await by.b.get(`/api/member/add-options?side=${side}`)); if (!place) continue;
    const { member } = ok(await by.b.post('/api/member/team', { requestId: randomUUID(), parentId: place.parentId, side: place.side, agreed: true, person: { fullName: 'Suresh Kumar', dateOfBirth: '1990-01-01', mobile: nextMobile(), pan: nextPan() } }));
    const [m] = await q('select login_id from members where id = $1', [member.id]); await q('update logins set must_change_password = false where id = $1', [m.login_id]); return { b: await inside(m.login_id), id: member.id, code: member.code, loginId: m.login_id };
  }
  throw Error('no empty place');
}
async function product(mrp = 100000, dp = 80000, stock = 1000, gstBp = 1800) {
  const { product: p } = ok(await owner.post('/api/admin/products', { code: `O-${++n}`, name: { en: `Order Item ${n}`, hi: `सामान ${n}` }, categoryId, mrpPaise: mrp, dpPaise: dp, gstBp, hsnCode: '21069099', isPublished: true }));
  ok(await owner.post(`/api/admin/products/${p.id}/stock`, { requestId: randomUUID(), quantity: stock, reason: 'purchase' })); return p.id as number;
}
const stockOf = async (id: number) => { const [p] = await q('select stock, reserved from products where id = $1', [id]); return [p.stock, p.reserved]; };
const put = async (b: Browser, id: number, quantity = 1) => ok(await b.put(`/api/cart/items/${id}`, { quantity }));
/** Places an order for what is in the cart, with the total that the summary shows. */
async function order(b: Browser, o: { priceType?: 'MRP' | 'DP'; address?: object; extra?: object; payBy?: string; requestId?: string; totalPaise?: number; wrongPrice?: string } = {}): Promise<Reply> {
  const address = o.address ?? home, seen = await b.post('/api/checkout/preview', { address, ...o.extra }); if (seen.status !== 200) return seen;
  const option = seen.data.options.find((x: any) => x.priceType === (o.priceType ?? seen.data.options[0].priceType));
  return b.post('/api/orders', { requestId: o.requestId ?? randomUUID(), priceType: o.wrongPrice ?? option.priceType, totalPaise: o.totalPaise ?? option.totalPaise ?? 1, address, payBy: o.payBy, ...o.extra });
}
const provider = (r: any): string => r.payment.razorpayOrderId;
async function pay(placed: any) { const id = provider(placed), p = payAt(id); assert.equal(await sendMessage(id, p), 200); return p; }
async function buy(b: Browser, items: [number, number][], o = {}) { for (const [id, x] of items) await put(b, id, x); const placed = ok(await order(b, o)); await pay(placed); return placed.order as { id: number; orderNo: string; totalPaise: number }; }
const statusOf = async (id: number) => (await q('select status from orders where id = $1', [id]))[0].status;

before(async () => {
  await startRazorpay();
  if ((await owner.login(OWNER, PW)).status !== 200) { ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW })); }
  if (!(await q(`select 1 from plan_versions where status = 'active'`)).length) { await q(`update plan_versions set orange_min_paise = 200000, week_closes_on = 7, red_valid_days = 15, orange_upgrade_days = 30, tds_bp = 200, effective_from = '2020-01-01'`); await q(`update plan_versions set status = 'active'`); }
  let [first] = await q('select id, login_id, member_code from members where place_id = (select id from tree_places where parent_id is null)');
  if (!first) {
    const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', 'alm9999999', 'x') returning id`), [p] = await q('insert into tree_places default values returning id');
    [first] = await q(`insert into members (member_code, login_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ('ALM9999999', $1, $2, 'Top Person', '1980-01-01', '9222222222', 'x', 'x', '234K', current_date, 'green', 'active', now()) returning id, login_id, member_code`, [l.id, p.id]);
  }
  top = { b: await inside(first.login_id), id: first.id, code: first.member_code, loginId: first.login_id };
  categoryId = ok(await owner.post('/api/admin/catalogue/categories', { name: { en: 'Orders' } })).item.id;
});
after(async () => { await stopRazorpay(); await db.end(); await pool.end(); });

test('shop settings: only for the right staff, checked, and without secret keys', async () => {
  const cust = await customer(), p = await product(); await put(cust.b, p); const early = ok(await cust.b.post('/api/checkout/preview', { address: home })); assert.deepEqual(early.waysToPay, []); assert.equal(early.canOrder, false); assert.equal(early.options[0].problem, 'NO_DELIVERY');
  refused(await cust.b.post('/api/orders', { requestId: randomUUID(), priceType: 'MRP', totalPaise: 1, address: home }), 503, 'PAYMENT_NOT_AVAILABLE');
  const at = '/api/admin/shop-settings', viewer = await admin(['payment_settings:view']), seller = { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' }, put_ = (b: unknown, who = owner) => who.put(at, b);
  assert.deepEqual(ok(await viewer.b.get(at)).settings.missing, ['Company name, address and GSTIN', 'Delivery charges']); refused(await put_({ seller }, viewer.b), 403, 'NOT_ALLOWED'); refused(await (await admin(['retail_orders:edit'])).b.get(at), 403, 'NOT_ALLOWED');
  const india = { stateCode: null, orderFromPaise: 0, chargePaise: 8000 };
  for (const bad of [{}, { seller: { ...seller, gstin: '27ABCDE1234F1Z5' } }, { seller: { ...seller, gstin: 'x' } }, { deliveryRates: [india, india] }, { deliveryRates: [{ ...india, orderFromPaise: 100 }] }, { couriers: [{ name: 'Fast', trackingUrl: 'javascript:alert(1)' }] }, { razorpayKeySecret: 'x' }, { gstRates: [{ gstBp: 1.5, isActive: true }] }]) refused(await put_(bad), 400, 'CHECK_DETAILS');
  refused(await put_({ deliveryRates: [india, { ...india, stateCode: '99' }] }), 400, 'WRONG_STATE');
  const saved = ok(await put_({ seller, payment: { razorpay: true, upiQr: true }, deliveryRates: [{ stateCode: '24', orderFromPaise: 0, chargePaise: 4000 }, { stateCode: '24', orderFromPaise: 100000, chargePaise: 0 }, { stateCode: '27', orderFromPaise: 0, chargePaise: 9000 }], couriers: [{ name: 'Fast Courier', trackingUrl: 'https://track.example.test/?no={number}' }, { name: 'Old Courier', isActive: false }] })).settings;
  assert.deepEqual(saved.missing, []); assert.equal(saved.razorpay.mode, 'test'); assert.ok(!JSON.stringify(saved).includes(process.env.RAZORPAY_KEY_SECRET!)); courierId = saved.couriers.find((c: any) => c.name === 'Fast Courier').id;
  refused(await put_({ couriers: [{ name: 'Fast Courier' }] }), 409, 'NAME_USED'); assert.equal((await q(`select count(*)::int c from audit_log where action = 'shop_settings_changed'`))[0].c, 1);
});
test('the summary shows the right price, delivery charge and problems', async () => {
  const p = await product(60000, 50000, 5), c = await customer(), see = async (address?: object) => ok(await c.b.post('/api/checkout/preview', { address })); refused(await c.b.post('/api/checkout/preview', {}), 409, 'CART_EMPTY'); refused(await new Browser().post('/api/checkout/preview', {}), 401, 'LOGIN_NEEDED');
  await put(c.b, p); let s = await see(); assert.equal(s.options[0].totalPaise, null); assert.equal(s.canOrder, false);
  s = await see(home); assert.deepEqual([s.options[0].deliveryPaise, s.options[0].totalPaise, s.canOrder, s.canBeReturned], [4000, 64000, true, true]); assert.ok(!/dp/i.test(JSON.stringify(s)));
  assert.equal((await see(far)).options[0].deliveryPaise, 9000); assert.equal((await see({ ...far, stateCode: '29', pincode: '560001' })).options[0].problem, 'NO_DELIVERY'); await put(c.b, p, 2); assert.equal((await see(home)).options[0].deliveryPaise, 0);
  await q('update products set stock = 1 where id = $1', [p]); s = await see(home); assert.equal(s.items[0].problem, 'NOT_ENOUGH'); assert.equal(s.canOrder, false);
  refused(await c.b.post('/api/checkout/preview', { forMemberId: top.id, items: [{ productId: p, quantity: 1 }] }), 403, 'NOT_ALLOWED');
});
test('a customer orders, pays, and the order is confirmed once', async () => {
  const p = await product(60000, 50000, 10), c = await customer(), requestId = randomUUID(); await put(c.b, p, 1);
  refused(await order(c.b, { totalPaise: 100 }), 409, 'PRICE_CHANGED'); refused(await order(c.b, { wrongPrice: 'DP' }), 409, 'WRONG_PRICE_TYPE'); assert.deepEqual(await stockOf(p), [10, 0]);
  const taps = await Promise.all(Array.from({ length: 4 }, () => order(c.b, { requestId }))); taps.forEach(ok); assert.equal(new Set(taps.map(t => t.data.order.id)).size, 1);
  const placed = taps[0]!.data; assert.match(placed.order.orderNo, /^R\d{6}-\d{6}$/); assert.deepEqual(await stockOf(p), [10, 1]); assert.equal(placed.payment.amountPaise, 64000); assert.equal(await statusOf(placed.order.id), 'pending');
  assert.ok(!JSON.stringify(placed).includes(process.env.RAZORPAY_KEY_SECRET!)); assert.equal(ok(await c.b.get('/api/cart')).items.length, 1);
  const id = provider(placed), paid = payAt(id), eventId = randomUUID();
  assert.equal(await sendMessage(id, paid, { secret: 'wrong' }), 401); assert.equal(await statusOf(placed.order.id), 'pending');
  assert.equal(await sendMessage(id, { ...paid, status: 'authorized' }), 200); assert.equal(await sendMessage(id, paid, { event: 'payment.failed' }), 200); assert.equal(await statusOf(placed.order.id), 'pending');
  const sent = await Promise.all([eventId, eventId, eventId, randomUUID(), randomUUID()].map(e => sendMessage(id, paid, { eventId: e }))); assert.ok(sent.every(s => s === 200));
  assert.equal(ok(await c.b.post(`/api/orders/${placed.order.id}/payment`)).paid, true); assert.deepEqual(await stockOf(p), [9, 0]);
  const [x] = await q(`select (select count(*)::int from payments where order_id = $1 and status = 'confirmed') paid, (select count(*)::int from payments where order_id = $1 and status in ('refund_due','refunded')) refunds, (select count(*)::int from invoices where order_id = $1) invoices, (select count(*)::int from stock_changes where order_id = $1) stock, (select count(*)::int from jobs where job_key = 'order_confirmed:' || $1) jobs`, [placed.order.id]); assert.deepEqual(x, { paid: 1, refunds: 0, invoices: 1, stock: 1, jobs: 1 });
  assert.ok(!(await q('select payload::text t from payment_messages')).some(r => /secret@|99999/.test(r.t)));
  const seen = ok(await c.b.get(`/api/orders/${placed.order.id}`)).order; assert.equal(seen.status, 'confirmed'); assert.equal(seen.shipTo.city, 'Ahmedabad'); assert.ok(!/dpPaise|dpValue|"DP"/i.test(JSON.stringify(seen))); assert.equal(ok(await c.b.get('/api/cart')).items.length, 0); assert.equal(ok(await c.b.get('/api/orders')).orders[0].id, placed.order.id); assert.equal(ok(await c.b.get('/api/addresses')).addresses.length, 1);
  refused(await (await customer()).b.post('/api/orders', { requestId, priceType: 'MRP', totalPaise: 64000, address: home }), 409, 'REQUEST_USED');
});
test('orders and invoices are private', async () => {
  const p = await product(), c = await customer(), o = await buy(c.b, [[p, 1]]), other = await customer(), staff = await admin(['invoices:view']), noStaff = await admin(['products:view']);
  for (const b of [other.b, top.b]) for (const path of ['', '/invoice']) refused(await b.get(`/api/orders/${o.id}${path}`), 404, 'NOT_FOUND'); refused(await other.b.post(`/api/orders/${o.id}/payment`), 404, 'NOT_FOUND'); refused(await noStaff.b.get(`/api/orders/${o.id}/invoice`), 403, 'NOT_ALLOWED'); refused(await new Browser().get(`/api/orders/${o.id}/invoice`), 401, 'LOGIN_NEEDED');
  for (const b of [c.b, staff.b]) { const res = await fetch(`${API}/api/orders/${o.id}/invoice`, { headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }), text = await res.text(); assert.equal(res.status, 200); assert.match(text, /A\d{4}-\d{8}/); assert.match(text, /1,000\.00/); assert.match(text, /CGST/); assert.match(res.headers.get('content-security-policy')!, /default-src 'none'/); }
  const viewer = await admin(['members:switch_login']); ok(await viewer.b.post(`/api/admin/members/${top.id}/switch-login`)); refused(await viewer.b.post('/api/orders', { requestId: randomUUID(), priceType: 'DP', totalPaise: 1, address: home }), 403, 'VIEW_ONLY');
});
test('a name with code in it cannot harm the invoice', async () => {
  const p = await product(), c = await customer(), o = await buy(c.b, [[p, 1]], { address: { ...home, house: '<script>alert(1)</script>' } }), res = await fetch(`${API}/api/orders/${o.id}/invoice`, { headers: { cookie: [...c.b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } }), text = await res.text();
  assert.ok(!text.includes('<script')); assert.ok(text.includes('&#60;script'));
});
test('GST is taken out of the price to the exact paise', () => {
  for (const gstBp of [0, 500, 1800, 4000]) for (const pricePaise of [1, 99, 101, 12345, 899000]) for (const same of [true, false]) {
    const l = taxLine({ name: 'x', hsnCode: '1', quantity: 3, pricePaise, gstBp }, same); assert.equal(l.taxablePaise + l.cgstPaise + l.sgstPaise + l.igstPaise, pricePaise * 3); assert.equal(l.cgstPaise, l.sgstPaise); assert.ok(same ? l.igstPaise === 0 : l.cgstPaise === 0); assert.ok(Math.abs((l.cgstPaise * 2 + l.igstPaise) - pricePaise * 3 * gstBp / (10000 + gstBp)) <= 1);
  }
  assert.deepEqual(taxLine({ name: 'x', hsnCode: '1', quantity: 1, pricePaise: 118000, gstBp: 1800 }, true), { name: 'x', hsnCode: '1', quantity: 1, pricePaise: 118000, gstBp: 1800, totalPaise: 118000, taxablePaise: 100000, cgstPaise: 9000, sgstPaise: 9000, igstPaise: 0 });
});
test('Red pays the minimum and becomes Orange, or ₹8,990 and becomes Green', async () => {
  const cheap = await product(150000, 120000), joinPack = await product(899000, 700000), a = await red(); await put(a.b, cheap);
  const s = ok(await a.b.post('/api/checkout/preview', { address: home })); assert.equal(s.options.length, 1); assert.equal(s.options[0].problem, 'BELOW_MINIMUM'); assert.equal(s.options[0].after.neededForOrangePaise, 50000); assert.ok(!JSON.stringify(s).includes('dpPaise')); refused(await order(a.b), 409, 'BELOW_MINIMUM');
  await put(a.b, cheap, 2); const placed = ok(await order(a.b)); assert.equal((await row(a)).type, 'red'); await pay(placed);
  let m = await row(a); const today = (await q(`select ((now() at time zone 'Asia/Kolkata')::date + 29)::text d`))[0].d; assert.deepEqual([m.type, m.status, m.mrp_total_paise], ['orange', 'active', 300000]); assert.equal((await q('select upgrade_deadline::text d from members where id = $1', [a.id]))[0].d, today);
  assert.equal((await q('select count(*)::int c from team_events where member_id = $1', [a.id]))[0].c, 0); const seen = ok(await a.b.get(`/api/orders/${placed.order.id}`)).order; assert.equal(seen.purpose, 'joining'); assert.equal(seen.member.type, 'orange'); assert.equal(seen.member.neededForGreenPaise, 599000); assert.equal(seen.member.month.isComplete, true);
  const g = await red(); await buy(g.b, [[joinPack, 1]]); m = await row(g); assert.deepEqual([m.type, m.status, m.orange_at], ['green', 'active', null]);
  const events = await q('select e.kind, e.event_key, p.kind period, e.place_id, extract(isodow from p.ends_on)::int ends from team_events e join periods p on p.id = e.period_id where e.member_id = $1', [g.id]); assert.deepEqual(events, [{ kind: 'green', event_key: `green:${g.id}`, period: 'week', place_id: m.place_id, ends: 7 }]);
});
test('Orange chooses MRP or DP each time, exactly as in the example', async () => {
  const o = await red(), start = await product(300000, 250000), next = await product(300000, 220000), last = await product(299000, 200000); await buy(o.b, [[start, 1]]); await put(o.b, next);
  const s = ok(await o.b.post('/api/checkout/preview', { address: home })), [mrp, dp] = s.options; assert.deepEqual([mrp.priceType, mrp.totalPaise, mrp.after.neededForGreenPaise, mrp.after.month.isComplete], ['MRP', 300000, 299000, true]); assert.deepEqual([dp.priceType, dp.totalPaise, dp.after.neededForGreenPaise, dp.after.month.isComplete], ['DP', 220000, 599000, true]); assert.equal(s.canBeReturned, false);
  await pay(ok(await order(o.b, { priceType: 'DP' }))); assert.equal((await row(o)).mrp_total_paise, 300000); await buy(o.b, [[next, 1]], { priceType: 'MRP' }); assert.deepEqual([(await row(o)).type, (await row(o)).mrp_total_paise], ['orange', 600000]);
  await buy(o.b, [[last, 1]], { priceType: 'MRP' }); assert.equal((await row(o)).type, 'green');
  assert.deepEqual(await q('select kind, dp_paise from team_events where member_id = $1 order by id', [o.id]), [{ kind: 'repurchase', dp_paise: 220000 }, { kind: 'repurchase', dp_paise: 220000 }, { kind: 'green', dp_paise: 0 }, { kind: 'repurchase', dp_paise: 200000 }]);
  await put(o.b, next); const now = ok(await o.b.post('/api/checkout/preview', { address: home })); assert.deepEqual(now.options.map((x: any) => x.priceType), ['DP']); refused(await order(o.b, { wrongPrice: 'MRP' }), 409, 'WRONG_PRICE_TYPE');
});
test('a sponsor can buy for the new Red person', async () => {
  const sponsor = await red(); await buy(sponsor.b, [[await product(899000, 700000), 1]]); const child = await red(sponsor), p = await product(250000, 200000), own = await product(); await put(sponsor.b, own);
  const extra = { forMemberId: child.id, items: [{ productId: p, quantity: 1 }] }; const s = ok(await sponsor.b.post('/api/checkout/preview', { ...extra, address: far })); assert.equal(s.buyer.isOther, true); assert.deepEqual(s.options.map((o: any) => o.priceType), ['MRP']); assert.ok(!JSON.stringify(s).includes('dpPaise'));
  refused(await top.b.post('/api/checkout/preview', { ...extra, address: far }), 404, 'NOT_FOUND'); refused(await sponsor.b.post('/api/checkout/preview', { forMemberId: child.id }), 400, 'CHECK_DETAILS'); refused(await sponsor.b.post('/api/checkout/preview', { items: extra.items }), 400, 'CHECK_DETAILS');
  const placed = ok(await order(sponsor.b, { extra, address: far })); await pay(placed); assert.equal((await row(child)).type, 'orange'); assert.equal(ok(await sponsor.b.get('/api/cart')).items.length, 1);
  for (const b of [sponsor.b, child.b]) assert.equal(ok(await b.get(`/api/orders/${placed.order.id}`)).order.member.type, 'orange'); assert.equal(ok(await child.b.get('/api/addresses')).addresses[0].city, 'Mumbai'); assert.ok(!ok(await sponsor.b.get('/api/addresses')).addresses.some((a: any) => a.city === 'Mumbai')); refused(await sponsor.b.post('/api/checkout/preview', { ...extra, address: far }), 409, 'ALREADY_PAID');
});
test('the last pieces are sold only once, even when many people buy together', async () => {
  const p = await product(60000, 50000, 3), people = await Promise.all(Array.from({ length: 12 }, () => customer())); await Promise.all(people.map(c => put(c.b, p)));
  const results = await Promise.all(people.map(c => c.b.post('/api/orders', { requestId: randomUUID(), priceType: 'MRP', totalPaise: 64000, address: home }))); assert.equal(results.filter(r => r.status === 200).length, 3); assert.ok(results.filter(r => r.status !== 200).every(r => r.code === 'PRODUCT_PROBLEM')); assert.deepEqual(await stockOf(p), [3, 3]);
  // Nobody pays. After 30 minutes the stock is free again.
  const ids = results.filter(r => r.status === 200).map(r => r.data.order.id); await q(`update orders set created_at = now() - interval '29 minutes' where id = any($1)`, [ids]); await closeLateOrders(); assert.deepEqual(await stockOf(p), [3, 3]);
  await q(`update orders set created_at = now() - interval '31 minutes' where id = any($1)`, [ids]); await closeLateOrders(); assert.deepEqual(await stockOf(p), [3, 0]); assert.equal(await statusOf(ids[0]), 'cancelled');
});
test('a new order replaces the unpaid one, but never one that is already paid', async () => {
  const p = await product(60000, 50000, 10), c = await customer(); await put(c.b, p); const first = ok(await order(c.b)); await put(c.b, p, 2); const second = ok(await order(c.b)); assert.equal(await statusOf(first.order.id), 'cancelled'); assert.deepEqual(await stockOf(p), [10, 2]);
  payAt(provider(second)); const r = await order(c.b); refused(r, 409, 'EARLIER_ORDER_PAID'); assert.equal(r.data.error.details.orderId, second.order.id); assert.equal(await statusOf(second.order.id), 'confirmed'); assert.deepEqual(await stockOf(p), [8, 0]);
});
test('late, double and lost payments', async () => {
  const p = await product(60000, 50000, 2), late = async () => { const c = await customer(); await put(c.b, p); const placed = ok(await order(c.b)); await q(`update orders set created_at = now() - interval '40 minutes' where id = $1`, [placed.order.id]); return { c, placed }; };
  const a = await late(); payAt(provider(a.placed)); await closeLateOrders(); assert.equal(await statusOf(a.placed.order.id), 'confirmed');        // the message was lost, but Razorpay was asked
  const b = await late(); await closeLateOrders(); assert.equal(await statusOf(b.placed.order.id), 'cancelled'); refused(await b.c.b.post(`/api/orders/${b.placed.order.id}/payment`), 409, 'ORDER_CLOSED');
  const c = await late(); await closeLateOrders(); await pay(b.placed); assert.equal(await statusOf(b.placed.order.id), 'confirmed'); assert.deepEqual(await stockOf(p), [0, 0]);                                       // opened again
  await pay(c.placed); assert.equal(await statusOf(c.placed.order.id), 'cancelled'); assert.deepEqual(await stockOf(p), [0, 0]);                  // nothing left: refund
  assert.equal(ok(await c.c.b.get(`/api/orders/${c.placed.order.id}`)).order.refund.refundDuePaise, 64000);
  const again = payAt(provider(b.placed)); await sendMessage(provider(b.placed), again);
  const { refunds } = ok(await owner.get('/api/admin/returns?list=refund_due')), of = (id: number) => refunds.find((r: any) => r.orderId === id); assert.equal(of(c.placed.order.id).why, 'Order cancelled'); assert.equal(of(b.placed.order.id).why, 'Paid twice'); assert.equal(of(a.placed.order.id), undefined);
  const at = `/api/admin/refunds/payment/${of(c.placed.order.id).id}`, looker = await admin(['returns:create']); refused(await looker.b.post(at, { reference: 'rfnd_1234' }), 403, 'NOT_ALLOWED'); refused(await owner.post(at, { reference: '' }), 400, 'CHECK_DETAILS'); ok(await owner.post(at, { reference: 'rfnd_1234' })); ok(await owner.post(at, { reference: 'rfnd_1234' })); refused(await owner.post(at, { reference: 'rfnd_9999' }), 409, 'NOTHING_TO_REFUND');
  assert.equal(ok(await c.c.b.get(`/api/orders/${c.placed.order.id}`)).order.refund.refundedPaise, 64000); const [good] = await q(`select id from payments where status = 'confirmed' limit 1`); refused(await owner.post(`/api/admin/refunds/payment/${good.id}`, { reference: 'rfnd_1234' }), 409, 'NOTHING_TO_REFUND');
});
test('the worker finds a payment whose message never came', async () => {
  const p = await product(), c = await customer(); await put(c.b, p); const placed = ok(await order(c.b)); payAt(provider(placed)); await checkWaitingPayments(); assert.equal(await statusOf(placed.order.id), 'pending');
  await q(`update payments set created_at = now() - interval '4 minutes' where order_id = $1`, [placed.order.id]); await checkWaitingPayments(); assert.equal(await statusOf(placed.order.id), 'confirmed');
});
test('UPI QR, and changing the way to pay', async () => {
  const p = await product(), c = await customer(); await put(c.b, p); const placed = ok(await order(c.b, { payBy: 'upi_qr' })), url: string = placed.payment.qrImageUrl, qr = url.match(/qr_[^.]+/)![0]; assert.equal(placed.payment.razorpayOrderId, undefined);
  const card = ok(await c.b.post(`/api/orders/${placed.order.id}/payment`, { payBy: 'razorpay' })); assert.equal(card.paid, false); assert.equal(provider(ok(await c.b.post(`/api/orders/${placed.order.id}/payment`, {}))), provider(card)); assert.equal(ok(await c.b.post(`/api/orders/${placed.order.id}/payment`, { payBy: 'upi_qr' })).payment.qrImageUrl, url);
  assert.equal(await sendMessage(qr, payAt(qr)), 200); assert.equal(await statusOf(placed.order.id), 'confirmed');
});
test('when Razorpay is down, the order is kept and can be paid later', async () => {
  const p = await product(60000, 50000, 5), c = await customer(), requestId = randomUUID(); await put(c.b, p); razorpay.down = true;
  try { refused(await order(c.b, { requestId }), 503, 'PAYMENT_NOT_AVAILABLE'); const [o] = await q('select id from orders where request_id = $1', [requestId]); await q(`update orders set created_at = now() - interval '40 minutes' where id = $1`, [o.id]); await q(`insert into payments (order_id, provider_order_id, amount_paise) values ($1, 'order_unknown', 1)`, [o.id]);
    await assert.rejects(closeLateOrders()); assert.equal(await statusOf(o.id), 'pending'); await q(`delete from payments where provider_order_id = 'order_unknown'`); await q('update orders set created_at = now() where id = $1', [o.id]); } finally { razorpay.down = false; }
  await pay(ok(await order(c.b, { requestId }))); assert.deepEqual(await stockOf(p), [4, 0]); assert.equal(razorpay.wrongLogin, 0);
});
test('a blocked member\'s payment goes to the refund list, and a paying Red person is not removed', async () => {
  const p = await product(250000, 200000, 10), a = await red(), expired = `update members set red_expires_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = $1`; await put(a.b, p); const placed = ok(await order(a.b)); await q(expired, [a.id]);
  await blockExpiredReds(); assert.equal((await row(a)).status, 'pending'); await pay(placed); assert.equal((await row(a)).type, 'orange'); await blockExpiredReds(); assert.equal((await row(a)).status, 'active');
  const b = await red(); await put(b.b, p); const lost = ok(await order(b.b)); await q(`update members set status = 'blocked', blocked_reason = 'by_admin' where id = $1`, [b.id]); await pay(lost); assert.equal(await statusOf(lost.order.id), 'cancelled'); assert.equal((await row(b)).type, 'red'); assert.deepEqual(await stockOf(p), [9, 0]); assert.equal((await q('select status from payments where order_id = $1', [lost.order.id]))[0].status, 'refund_due');
});
test('staff see only their own list, and can filter and search it', async () => {
  const p = await product(), c = await customer(), r = await buy(c.b, [[p, 1]]), m = await red(), mo = await buy(m.b, [[p, 3]]), retail = await admin(['retail_orders:view']), members = await admin(['member_orders:edit']);
  refused(await retail.b.get('/api/admin/orders/member'), 403, 'NOT_ALLOWED'); refused(await members.b.get('/api/admin/orders/retail'), 403, 'NOT_ALLOWED'); refused(await retail.b.get('/api/admin/orders/other'), 404, 'NOT_FOUND'); refused(await retail.b.get(`/api/admin/orders/retail/${mo.id}`), 404, 'NOT_FOUND'); refused(await retail.b.patch(`/api/admin/orders/retail/${r.id}`, { from: 'confirmed', status: 'processing' }), 403, 'NOT_ALLOWED'); refused(await members.b.patch(`/api/admin/orders/member/${r.id}`, { from: 'confirmed', status: 'processing' }), 404, 'NOT_FOUND');
  const find = async (b: Browser, kind: string, s: string) => ok(await b.get(`/api/admin/orders/${kind}?${s}`)).orders.map((o: any) => o.id), day = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d;
  for (const s of [`search=${r.orderNo.toLowerCase()}`, `search=${c.phone}`, `status=confirmed&payment=paid&from=${day}&to=${day}`]) assert.ok((await find(retail.b, 'retail', s)).includes(r.id), s); for (const s of [`search=${m.code}`, 'purpose=joining']) assert.ok((await find(members.b, 'member', s)).includes(mo.id), s); assert.ok(!(await find(members.b, 'member', '')).includes(r.id));
  for (const s of ['from=2020-01-01&to=2020-01-31', 'from=2999-01-01', 'search=nothing']) assert.deepEqual(await find(retail.b, 'retail', s), [], s); refused(await retail.b.get('/api/admin/orders/retail?from=1-1-2020'), 400, 'CHECK_DETAILS'); assert.ok((await find(retail.b, 'retail', 'payment=unpaid')).every((x: number) => x !== r.id));
  const d = ok(await members.b.get(`/api/admin/orders/member/${mo.id}`)).order; assert.equal(d.memberCode, m.code); assert.equal(d.payments.length, 1); assert.deepEqual(d.countedIn, []); assert.ok(!d.canMoveTo.includes('cancelled')); await buy(m.b, [[p, 1]], { priceType: 'DP' }); const [again] = await find(members.b, 'member', `search=${m.code}&purpose=repurchase`); const e = ok(await members.b.get(`/api/admin/orders/member/${again}`)).order; assert.equal(e.countedIn[0].kind, 'repurchase'); assert.equal(e.countedIn[0].from.slice(8), '01');
});
test('an order moves from Confirmed to Delivered', async () => {
  const p = await product(60000, 50000, 10), c = await customer(), o = await buy(c.b, [[p, 1]]), staff = await admin(['retail_orders:edit']), move = (from: string, status: string, more = {}) => staff.b.patch(`/api/admin/orders/retail/${o.id}`, { from, status, ...more });
  refused(await move('confirmed', 'pending'), 400, 'CHECK_DETAILS'); ok(await move('confirmed', 'processing')); ok(await move('confirmed', 'processing')); refused(await move('confirmed', 'shipped', { courierId, trackingNo: 'AB 123' }), 409, 'CHANGED_BY_OTHERS'); refused(await move('processing', 'shipped'), 400, 'TRACKING_NEEDED'); refused(await move('processing', 'shipped', { courierId: 9999, trackingNo: 'AB 123' }), 404, 'NOT_FOUND');
  const sent = ok(await move('processing', 'shipped', { courierId, trackingNo: 'AB 123' })).order; assert.equal(sent.trackingUrl, 'https://track.example.test/?no=AB%20123'); assert.equal(ok(await c.b.get(`/api/orders/${o.id}`)).order.trackingNo, 'AB 123'); refused(await move('shipped', 'cancelled', { reason: 'Customer called' }), 409, 'ALREADY_SENT');
  ok(await move('shipped', 'delivered')); refused(await move('delivered', 'shipped'), 400, 'CHECK_DETAILS'); ok(await move('delivered', 'shipped', { reason: 'Wrong tap' })); const d = ok(await staff.b.get(`/api/admin/orders/retail/${o.id}`)).order; assert.equal(d.history.at(-1).note, 'Wrong tap'); assert.equal(d.history.at(-1).by, 'Order Staff'); assert.equal((await q(`select count(*)::int c from audit_log where action = 'order_changed' and entity_id = $1`, [String(o.id)]))[0].c, 4);
  const wait = await customer(); await put(wait.b, p); const unpaid = ok(await order(wait.b)); refused(await staff.b.patch(`/api/admin/orders/retail/${unpaid.order.id}`, { from: 'pending', status: 'confirmed' }), 409, 'NOT_PAID');
});
test('a paid retail order can be cancelled before it is sent, a member order cannot', async () => {
  const p = await product(60000, 50000, 10), c = await customer(), o = await buy(c.b, [[p, 2]]), at = `/api/admin/orders/retail/${o.id}`; refused(await owner.patch(at, { from: 'confirmed', status: 'cancelled' }), 400, 'CHECK_DETAILS'); ok(await owner.patch(at, { from: 'confirmed', status: 'cancelled', reason: 'Customer called' })); assert.deepEqual(await stockOf(p), [10, 0]);
  assert.ok(ok(await owner.get('/api/admin/returns?list=refund_due')).refunds.some((r: any) => r.orderId === o.id && r.amountPaise === o.totalPaise)); refused(await owner.patch(at, { from: 'cancelled', status: 'processing' }), 409, 'ORDER_CANCELLED');
  const m = await red(), mo = await buy(m.b, [[await product(250000, 200000), 1]]); refused(await owner.patch(`/api/admin/orders/member/${mo.id}`, { from: 'confirmed', status: 'cancelled', reason: 'Please' }), 409, 'MEMBER_ORDER');
});
test('returns: recorded, decided, back to stock, and refunded', async () => {
  const p = await product(60000, 50000, 10), z = await product(20000, 10000, 10), c = await customer(), o = await buy(c.b, [[p, 3], [z, 1]]), staff = await admin(['returns:create', 'retail_orders:edit']), boss = await admin(['returns:approve']), requestId = randomUUID();
  const items = ok(await staff.b.get(`/api/admin/orders/retail/${o.id}`)).order.items, [first, second] = items, send = (list: object[], more = {}) => staff.b.post('/api/admin/returns', { requestId: randomUUID(), orderId: o.id, reason: 'Broken', items: list, ...more });
  refused(await send([{ itemId: first.itemId, quantity: 1 }]), 409, 'NOT_SENT'); ok(await staff.b.patch(`/api/admin/orders/retail/${o.id}`, { from: 'confirmed', status: 'delivered', courierId, trackingNo: 'X123' }));
  const r = ok(await send([{ itemId: first.itemId, quantity: 2 }, { itemId: second.itemId, quantity: 1 }], { requestId })).return; assert.equal(ok(await send([{ itemId: first.itemId, quantity: 2 }], { requestId })).return.id, r.id); assert.equal(r.refundPaise, 140000);
  refused(await send([{ itemId: first.itemId, quantity: 2 }]), 409, 'TOO_MANY'); refused(await send([{ itemId: 999999, quantity: 1 }]), 404, 'NOT_FOUND'); const two = await Promise.all([1, 2].map(() => send([{ itemId: first.itemId, quantity: 1 }]))); assert.equal(two.filter(x => x.status === 200).length, 1); const extra = two.find(x => x.status === 200)!.data.return;
  refused(await staff.b.patch(`/api/admin/returns/${r.id}`, { decision: 'approve' }), 403, 'NOT_ALLOWED'); refused(await boss.b.post('/api/admin/returns', {}), 403, 'NOT_ALLOWED'); refused(await owner.post(`/api/admin/refunds/return/${r.id}`, { reference: 'rfnd_1' }), 409, 'NOTHING_TO_REFUND');
  await Promise.all([1, 2, 3].map(async () => ok(await boss.b.patch(`/api/admin/returns/${r.id}`, { decision: 'approve', backToStock: [first.itemId] })))); assert.deepEqual(await stockOf(p), [9, 0]); assert.deepEqual(await stockOf(z), [9, 0]);
  refused(await boss.b.patch(`/api/admin/returns/${r.id}`, { decision: 'reject', reason: 'No' + 'pe' }), 409, 'ALREADY_DECIDED'); assert.equal(ok(await boss.b.patch(`/api/admin/returns/${extra.id}`, { decision: 'reject', reason: 'Used product' })).return.status, 'rejected'); ok(await send([{ itemId: first.itemId, quantity: 1 }]));
  const due = ok(await boss.b.get('/api/admin/returns?list=refund_due')).refunds.find((x: any) => x.kind === 'return' && x.id === r.id); assert.equal(due.amountPaise, 140000); ok(await boss.b.post(`/api/admin/refunds/return/${r.id}`, { reference: 'rfnd_77' })); assert.ok(ok(await boss.b.get('/api/admin/returns?status=refunded')).returns.some((x: any) => x.id === r.id && x.refundReference === 'rfnd_77'));
  const m = await red(), mo = await buy(m.b, [[await product(250000, 200000), 1]]); refused(await staff.b.post('/api/admin/returns', { requestId: randomUUID(), orderId: mo.id, reason: 'Broken', items: [{ itemId: 1, quantity: 1 }] }), 404, 'NOT_FOUND');
});
test('many payments together: invoice numbers have no gap and the stock is exact', async () => {
  await q('delete from request_counts');       // the sign-up limit is tested in part 3
  const a = await product(60000, 50000, 100), b = await product(70000, 50000, 100), people = await Promise.all(Array.from({ length: 20 }, () => customer()));
  const placed = await Promise.all(people.map(async (c, i) => { for (const id of i % 2 ? [a, b] : [b, a]) await put(c.b, id); return ok(await order(c.b, { address: i % 3 ? home : far })); }));
  await Promise.all(placed.flatMap(x => { const p = payAt(provider(x)); return [sendMessage(provider(x), p), sendMessage(provider(x), p)]; })); assert.deepEqual([await stockOf(a), await stockOf(b)], [[80, 0], [80, 0]]);
  const numbers = (await q('select invoice_no from invoices order by invoice_no')).map(r => Number(r.invoice_no.slice(-8))); assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  const [wrong] = await q(`select count(*)::int c from invoices v join orders o on o.id = v.order_id where v.taxable_paise + v.cgst_paise + v.sgst_paise + v.igst_paise <> o.total_paise or (v.igst_paise > 0) <> (v.state_code <> '24')`); assert.equal(wrong.c, 0);
  const staff = await admin(['invoices:view']), { invoices } = ok(await staff.b.get('/api/admin/invoices?kind=retail')); assert.ok(invoices.length > 0); assert.equal(ok(await staff.b.get(`/api/admin/invoices?search=${invoices[0].invoiceNo}`)).invoices.length, 1); assert.equal(ok(await staff.b.get('/api/admin/invoices?to=2020-01-01')).invoices.length, 0); refused(await (await admin(['retail_orders:view'])).b.get('/api/admin/invoices'), 403, 'NOT_ALLOWED');
});
test('after everything, all counts still agree', async () => {
  const [x] = await q(`select (select count(*)::int from products p where reserved <> (select coalesce(sum(i.quantity), 0) from order_items i join orders o on o.id = i.order_id where i.product_id = p.id and o.status = 'pending') and p.code like 'O-%') reserved,
    (select count(*)::int from (select product_id, sum(quantity) s from stock_changes group by 1) c join products p on p.id = c.product_id where p.code like 'O-%' and p.stock <> c.s and p.mrp_paise <> 60000) stock,
    (select count(*)::int from orders o where paid_at is not null and status <> 'cancelled' and (select count(*) from payments where order_id = o.id and status = 'confirmed') <> 1) paid,
    (select count(*)::int from members m where type = 'green' and (select count(*) from team_events where member_id = m.id and kind = 'green') <> 1 and exists (select 1 from orders where member_id = m.id and purpose = 'joining' and paid_at is not null)) greens`);
  assert.deepEqual(x, { reserved: 0, stock: 0, paid: 0, greens: 0 });
});
test('weeks and months', async () => {
  assert.deepEqual(periodOf('week', '2026-12-25', 7), { from: '2026-12-21', to: '2026-12-27' }); assert.deepEqual(periodOf('week', '2026-12-27', 7), { from: '2026-12-21', to: '2026-12-27' }); assert.deepEqual(periodOf('week', '2026-12-28', 5), { from: '2026-12-26', to: '2027-01-01' }); assert.deepEqual(periodOf('month', '2028-02-10', 1), { from: '2028-02-01', to: '2028-02-29' }); assert.deepEqual(periodOf('month', '2026-12-31', 1), { from: '2026-12-01', to: '2026-12-31' });
  await q(`update periods set closed_at = now() where kind = 'week'`); const g = await red(); await buy(g.b, [[await product(899000, 700000), 1]]); const [e] = await q(`select p.starts_on > (now() at time zone 'Asia/Kolkata')::date as next from team_events e join periods p on p.id = e.period_id where e.member_id = $1`, [g.id]); assert.equal(e.next, true); await q(`update periods set closed_at = null`);
});
