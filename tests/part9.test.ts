// The six items of the old admin panel: bank transfer, company bank accounts, admin charge, income details, business numbers, company details.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';
import { pool } from '../src/server/db.ts';
import { prepareIncome } from '../src/server/income.ts';
import { checkWaitingPayments, closeLateOrders } from '../src/server/payments.ts';
import { addDays, periodOf } from '../src/server/periods.ts';
import { encrypt, fingerprint } from '../src/server/secret.ts';
import { Browser, db, ok, refused } from './client.ts';
import { payAt, razorpay, sendMessage, startRazorpay, stopRazorpay } from './fake-razorpay.ts';

const RS = 100, PW = 'Green-Mango-42', OWNER = 'owner@example.test', API = process.env.API!, owner = new Browser(), at = '/api/admin/shop-settings';
const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
let n = 0, mobile = 8500000000, categoryId = 0, today = '';
const nextMobile = () => String(++mobile), nextPan = () => `${String.fromCharCode(65 + Math.floor(n / 26) % 26, 65 + n % 26)}NPB${1000 + ++n}T`, reference = () => `UTIB${randomUUID().replaceAll('-', '').slice(0, 12)}`.toUpperCase();
const home = { house: '12 Rose Society', area: 'Bhadra', city: 'Ahmedabad', stateCode: '24', pincode: '382001' };
async function inside(loginId: number): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; }
async function staff(access: string[]) {
  const { admin } = ok(await owner.post('/api/admin/admins', { fullName: `Bank Staff ${String.fromCharCode(65 + n++ % 26)}`, email: `bank${randomUUID().slice(0, 8)}@example.test`, mobile: nextMobile(), access, password: PW }));
  await q('update logins set must_change_password = false, password_hash = (select password_hash from logins where login_name = $2) where id = $1', [admin.loginId, OWNER]); return { b: await inside(admin.loginId), id: admin.id as number, name: admin.fullName as string };
}
const open = (b: Browser, path: string) => fetch(API + path, { headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
async function customer() { const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('customer', $1, 'x') returning id`, [nextMobile()]), [c] = await q(`insert into customers (login_id, full_name, mobile) values ($1, 'Neha Desai', $2) returning id`, [l.id, String(mobile)]); return { b: await inside(l.id), id: c.id as number }; }
type Member = { b: Browser; id: number; code: string }; let top: Member;
async function red(): Promise<Member> {
  for (const side of ['L', 'R']) {
    const { place } = ok(await top.b.get(`/api/member/add-options?side=${side}`)); if (!place) continue;
    const { member } = ok(await top.b.post('/api/member/team', { requestId: randomUUID(), parentId: place.parentId, side: place.side, agreed: true, person: { fullName: 'Suresh Kumar', dateOfBirth: '1990-01-01', mobile: nextMobile(), pan: nextPan() } }));
    const [m] = await q('select login_id from members where id = $1', [member.id]); await q('update logins set must_change_password = false where id = $1', [m.login_id]); return { b: await inside(m.login_id), id: member.id, code: member.code };
  }
  throw Error('no empty place');
}
async function product(mrp = 60000, dp = 50000, stock = 100) {
  const { product: p } = ok(await owner.post('/api/admin/products', { code: `B-${++n}-${randomUUID().slice(0, 4)}`, name: { en: `Bank Item ${n}` }, categoryId, mrpPaise: mrp, dpPaise: dp, gstBp: 1800, hsnCode: '21069099', isPublished: true }));
  ok(await owner.post(`/api/admin/products/${p.id}/stock`, { requestId: randomUUID(), quantity: stock, reason: 'purchase' })); return p.id as number;
}
const stockOf = async (id: number) => { const [p] = await q('select stock, reserved from products where id = $1', [id]); return [p.stock, p.reserved]; }, orderRow = async (id: number) => (await q('select * from orders where id = $1', [id]))[0], paymentsOf = (id: number) => q('select * from payments where order_id = $1 order by id', [id]);
async function order(b: Browser, id: number, payBy: string, o: { quantity?: number; to?: Browser } = {}) {
  ok(await b.put(`/api/cart/items/${id}`, { quantity: o.quantity ?? 1 })); const option = ok(await b.post('/api/checkout/preview', { address: home })).options[0];
  return b.post('/api/orders', { requestId: randomUUID(), priceType: option.priceType, totalPaise: option.totalPaise, address: home, payBy });
}
const confirm = (b: Browser, kind: string, o: { id: number; totalPaise: number }, more: object = {}) => b.post(`/api/admin/orders/${kind}/${o.id}/payment`, { password: PW, amountPaise: o.totalPaise, reference: reference(), ...more });
const account = { bankName: 'State Bank of India', holder: 'Almighty Test', accountNo: '001234567890', ifsc: 'SBIN0001234', accountType: 'current', showToBuyers: true };

before(async () => {
  await startRazorpay(); await q('delete from request_counts');
  if ((await owner.login(OWNER, PW)).status !== 200) { ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW })); }
  today = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d;
  if (!(await q(`select 1 from plan_versions where status = 'active'`)).length) { await q('update plan_levels set commission_bp = coalesce(commission_bp, 300), monthly_min_paise = coalesce(monthly_min_paise, 200000)'); await q(`update plan_versions set orange_min_paise = 200000, week_closes_on = 7, red_valid_days = 15, orange_upgrade_days = 30, tds_bp = 200, effective_from = '2020-01-01'`); await q(`update plan_versions set status = 'active'`); }
  let [first] = await q('select id, login_id, member_code from members where place_id = (select id from tree_places where parent_id is null)');
  if (!first) {
    const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', 'alm9999999', 'x') returning id`), [p] = await q('insert into tree_places default values returning id');
    [first] = await q(`insert into members (member_code, login_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ('ALM9999999', $1, $2, 'Top Person', '1980-01-01', '9222222222', 'x', 'x', '234K', current_date, 'green', 'active', now()) returning id, login_id, member_code`, [l.id, p.id]);
  }
  await q(`update members set type = 'green', status = 'active', green_at = coalesce(green_at, now()), blocked_reason = null where id = $1`, [first.id]); top = { b: await inside(first.login_id), id: first.id, code: first.member_code };
  categoryId = ok(await owner.post('/api/admin/catalogue/categories', { name: { en: 'Bank' } })).item.id; await q('delete from company_bank_accounts');
  ok(await owner.put(at, { seller: { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' }, payment: { razorpay: true, upiQr: true, bankTransfer: false, bankDays: 2 }, deliveryRates: [{ stateCode: '24', orderFromPaise: 0, chargePaise: 4000 }] }));
});
after(async () => { await stopRazorpay(); await db.end(); await pool.end(); });

// ----- Company bank accounts and bank transfer -----

test('company bank accounts: added, changed, hidden, never deleted', async () => {
  const save = (bankAccounts: object[], who = owner) => who.put(at, { bankAccounts }), look = await staff(['payment_settings:view']);
  for (const bad of [{ accountNo: '12 34' }, { accountNo: '12345' }, { ifsc: 'SBIN1001234' }, { ifsc: 'x' }, { holder: '' }, { accountType: 'gold' }, { openingPaise: 1.5 }, { phone: 'call me' }, { id: 0 }]) refused(await save([{ ...account, ...bad }]), 400, 'CHECK_DETAILS');
  refused(await save([account], look.b), 403, 'NOT_ALLOWED'); refused(await save([{ ...account, id: 999999999 }]), 404, 'NOT_FOUND');
  const [one] = ok(await save([{ ...account, ifsc: 'sbin0001234', openingPaise: 50_000 * RS, note: 'Main account' }])).settings.bankAccounts; assert.deepEqual([one.ifsc, one.accountNo, one.openingPaise, one.isActive, one.showToBuyers, one.phone], ['SBIN0001234', '001234567890', 50_000 * RS, true, true, null]);
  refused(await save([account]), 409, 'NAME_USED'); const { bankAccounts } = ok(await save([{ ...account, id: one.id, bankName: 'SBI', showToBuyers: false }, { ...account, bankName: 'Office cash bank', accountNo: '555555555555', showToBuyers: false }])).settings; assert.deepEqual(bankAccounts.map((a: any) => [a.id === one.id, a.bankName]), [[true, 'SBI'], [false, 'Office cash bank']]);
  // All or nothing: the second line is wrong, so the first is not saved
  refused(await save([{ ...account, bankName: 'Changed', id: one.id }, { ...account, accountNo: '555555555555' }]), 409, 'NAME_USED'); assert.equal(ok(await look.b.get(at)).settings.bankAccounts[0].bankName, 'SBI');
});
test('bank transfer is offered only when it is on and there is an account to show', async () => {
  const c = await customer(), p = await product(), ways = async () => ok(await c.b.post('/api/checkout/preview', { address: home })).waysToPay; ok(await c.b.put(`/api/cart/items/${p}`, { quantity: 1 }));
  for (const bankDays of [0, 8, 1.5]) refused(await owner.put(at, { payment: { razorpay: true, upiQr: true, bankTransfer: true, bankDays } }), 400, 'CHECK_DETAILS');
  assert.deepEqual(await ways(), ['razorpay', 'upi_qr']); refused(await order(c.b, p, 'bank'), 503, 'PAYMENT_NOT_AVAILABLE');
  const s = ok(await owner.put(at, { payment: { razorpay: true, upiQr: true, bankTransfer: true } })).settings; assert.deepEqual(s.missing, ['A bank account that buyers can see']); assert.equal(s.payment.bankDays, 2); assert.deepEqual(await ways(), ['razorpay', 'upi_qr']);
  const [one] = s.bankAccounts, r = ok(await owner.put(at, { bankAccounts: [{ ...account, id: one.id, openingPaise: 777 * RS, phone: '079 1234567' }] })).settings; assert.deepEqual(r.missing, []); assert.deepEqual(await ways(), ['razorpay', 'upi_qr', 'bank']);
  ok(await owner.put(at, { payment: { razorpay: true, upiQr: false } })); assert.deepEqual(await ways(), ['razorpay', 'bank']);                // an old page that does not know bank transfer does not turn it off
});
let clerk: Awaited<ReturnType<typeof staff>>;
test('a customer pays by bank transfer, and staff confirm it', async () => {
  clerk = await staff(['retail_orders:view', 'retail_orders:confirm_payment']); const viewer = await staff(['retail_orders:view', 'retail_orders:edit']), members = await staff(['member_orders:view', 'member_orders:confirm_payment']);
  const c = await customer(), other = await customer(), p = await product(60000, 50000, 10), calls = razorpay.calls, placed = ok(await order(c.b, p, 'bank', { quantity: 2 })), o = placed.order;
  assert.deepEqual([placed.payment.payBy, placed.payment.amountPaise, placed.payment.writeThis], ['bank', 124000, o.orderNo]); assert.deepEqual(placed.payment.bankAccounts, [{ bankName: account.bankName, holder: account.holder, accountNo: account.accountNo, ifsc: account.ifsc, accountType: 'current', note: null }]);
  const hours = (Date.parse(placed.payment.payBefore) - Date.now()) / 3_600_000; assert.ok(hours > 47.9 && hours <= 48, String(hours)); assert.deepEqual(await stockOf(p), [10, 2]);
  // Again gives the same, with no extra days. Razorpay is never asked
  const again = ok(await c.b.post(`/api/orders/${o.id}/payment`, { payBy: 'bank' })); assert.deepEqual([again.paid, again.payment], [false, placed.payment]); assert.equal((await paymentsOf(o.id)).length, 1); await q(`update payments set created_at = now() - interval '30 hours' where order_id = $1`, [o.id]); await q(`update orders set created_at = now() - interval '30 hours' where id = $1`, [o.id]); await checkWaitingPayments(); await closeLateOrders(); assert.equal(razorpay.calls, calls); assert.equal((await orderRow(o.id)).status, 'pending'); assert.equal((await paymentsOf(o.id))[0].status, 'started');
  const mine = ok(await c.b.get(`/api/orders/${o.id}`)).order; assert.deepEqual([mine.status, mine.payByBank, mine.payBefore], ['pending', true, placed.payment.payBefore]); refused(await other.b.post(`/api/orders/${o.id}/payment`, { payBy: 'bank' }), 404, 'NOT_FOUND');
  // Staff find it in the list and on the dashboard
  const list = ok(await clerk.b.get('/api/admin/orders/retail?payment=bank')).orders; assert.ok(list.some((x: any) => x.id === o.id && x.payUntil)); const seen = ok(await clerk.b.get(`/api/admin/orders/retail/${o.id}`)).order; assert.deepEqual([seen.canConfirmPayment, seen.payments], [true, []]);
  // Not by just anybody, and not with wrong details
  refused(await confirm(viewer.b, 'retail', o), 403, 'NOT_ALLOWED'); refused(await confirm(members.b, 'retail', o), 403, 'NOT_ALLOWED'); refused(await confirm(members.b, 'member', o), 404, 'NOT_FOUND'); refused(await confirm(c.b, 'retail', o), 403, 'NOT_ALLOWED'); refused(await confirm(new Browser(), 'retail', o), 401, 'LOGIN_NEEDED'); refused(await confirm(clerk.b, 'retail', { ...o, id: 999999999 }), 404, 'NOT_FOUND');
  refused(await confirm(clerk.b, 'retail', o, { password: 'wrong' }), 403, 'WRONG_PASSWORD'); for (const bad of [{ password: undefined }, { reference: '' }, { reference: 'AB 12 <b>' }, { reference: 'pay_123456' }, { amountPaise: 0 }, { extra: 1 }]) refused(await confirm(clerk.b, 'retail', o, bad), 400, 'CHECK_DETAILS');
  const less = await confirm(clerk.b, 'retail', o, { amountPaise: 123900 }); refused(less, 409, 'AMOUNT_DIFFERENT'); assert.equal(less.data.error.details.totalPaise, 124000); assert.equal((await orderRow(o.id)).status, 'pending');
  // Two taps at the same moment: only one counts
  const ref = reference(), two = await Promise.all([1, 2].map(() => confirm(clerk.b, 'retail', o, { reference: ` ${ref.toLowerCase()} ` }))); assert.deepEqual(two.map(r => r.status).sort(), [200, 409]); assert.equal(two.find(r => r.status === 409)!.code, 'ALREADY_PAID'); assert.equal(two.find(r => r.status === 200)!.data.result, 'confirmed');
  const done = two.find(r => r.status === 200)!.data.order; assert.deepEqual([done.status, done.canConfirmPayment, done.payments.length], ['confirmed', false, 1]); assert.deepEqual([done.payments[0].method, done.payments[0].paymentId, done.payments[0].status, done.payments[0].confirmedBy], ['bank_transfer', ref, 'confirmed', clerk.name]); assert.deepEqual([done.history.at(-1).status, done.history.at(-1).note, done.history.at(-1).by], ['confirmed', 'Paid by bank transfer', clerk.name]);
  assert.deepEqual(await stockOf(p), [8, 0]); assert.equal(ok(await c.b.get('/api/cart')).count, 0); assert.equal((await q('select count(*)::int c from invoices where order_id = $1', [o.id]))[0].c, 1); assert.ok(!ok(await clerk.b.get('/api/admin/orders/retail?payment=bank')).orders.some((x: any) => x.id === o.id));
  const buyer = ok(await c.b.get(`/api/orders/${o.id}`)).order; assert.equal(buyer.status, 'confirmed'); assert.ok(!JSON.stringify(buyer).includes(clerk.name));
  const log = await q(`select admin_id, new_values from audit_log where action = 'bank_payment_confirmed' and entity_id = $1`, [String(o.id)]); assert.deepEqual(log, [{ admin_id: clerk.id, new_values: { orderNo: o.orderNo, amountPaise: 124000, reference: ref, result: 'confirmed' } }]);
  // The same transfer cannot pay a second order
  const next = ok(await order(other.b, p, 'bank')).order; refused(await confirm(clerk.b, 'retail', next, { reference: ref }), 409, 'REFERENCE_USED'); assert.deepEqual([(await orderRow(next.id)).status, await stockOf(p)], ['pending', [8, 1]]); assert.equal(ok(await confirm(clerk.b, 'retail', next)).result, 'confirmed');
});
test('changing between bank transfer and online payment', async () => {
  const c = await customer(), p = await product(), o = ok(await order(c.b, p, 'razorpay')).order, bank = ok(await c.b.post(`/api/orders/${o.id}/payment`, { payBy: 'bank' })); assert.equal(bank.payment.writeThis, o.orderNo); assert.equal((await paymentsOf(o.id)).length, 2);
  // It pays online after all. The bank line is closed by the worker, and staff cannot confirm it a second time
  const card = ok(await c.b.post(`/api/orders/${o.id}/payment`, { payBy: 'razorpay' })).payment.razorpayOrderId; assert.equal(await sendMessage(card, payAt(card)), 200); assert.equal((await orderRow(o.id)).status, 'confirmed'); refused(await confirm(clerk.b, 'retail', o), 409, 'ALREADY_PAID'); await checkWaitingPayments(); assert.deepEqual((await paymentsOf(o.id)).map(x => x.status).sort(), ['confirmed', 'failed']);
  // Online money whose message was lost is found before staff can confirm
  const d = await customer(), l = ok(await order(d.b, p, 'razorpay')); payAt(l.payment.razorpayOrderId); refused(await confirm(clerk.b, 'retail', l.order), 409, 'ALREADY_PAID'); assert.equal((await orderRow(l.order.id)).status, 'confirmed');
  // A QR of a bank order that waits for days is made new when the old one is over
  ok(await owner.put(at, { payment: { razorpay: true, upiQr: true } })); const e = await customer(), w = ok(await order(e.b, p, 'bank')).order, qr = async () => ok(await e.b.post(`/api/orders/${w.id}/payment`, { payBy: 'upi_qr' })).payment.qrImageUrl, first = await qr(); assert.equal(await qr(), first); await q(`update payments set created_at = now() - interval '40 minutes' where order_id = $1`, [w.id]); await q(`update orders set created_at = now() - interval '40 minutes' where id = $1`, [w.id]); assert.notEqual(await qr(), first);
  // Nobody can say "paid" with a made-up message about a bank order
  assert.equal(await sendMessage(`bank_${w.id}`, { id: 'pay_fake', amount: w.totalPaise, currency: 'INR', status: 'captured', method: 'upi', order_id: `bank_${w.id}` }), 200); assert.equal((await orderRow(w.id)).status, 'pending');
});
test('the days are over: closed, opened again when the money came, or given back', async () => {
  const p = await product(60000, 50000, 2), late = async () => { const c = await customer(), { order: o } = ok(await order(c.b, p, 'bank')); await q(`update orders set created_at = now() - interval '3 days', pay_until = now() - interval '1 minute' where id = $1`, [o.id]); return { c, o }; };
  const a = await late(), b = await late(); refused(await a.c.b.post(`/api/orders/${a.o.id}/payment`, { payBy: 'bank' }), 409, 'ORDER_CLOSED'); await closeLateOrders(); assert.deepEqual([(await orderRow(a.o.id)).status, await stockOf(p)], ['cancelled', [2, 0]]);
  assert.equal(ok(await confirm(clerk.b, 'retail', a.o)).result, 'confirmed'); assert.deepEqual([(await orderRow(a.o.id)).status, await stockOf(p)], ['confirmed', [1, 0]]); assert.equal(ok(await clerk.b.get(`/api/admin/orders/retail/${a.o.id}`)).order.history.at(-1).note, 'Paid by bank transfer. Paid late, opened again');
  const x = await customer(); assert.equal(ok(await confirm(clerk.b, 'retail', ok(await order(x.b, p, 'bank')).order)).result, 'confirmed');                                // the last piece is sold
  const r = ok(await confirm(clerk.b, 'retail', b.o)); assert.deepEqual([r.result, r.order.status, r.order.payments[0].status], ['refund_due', 'cancelled', 'refund_due']); const due = ok(await owner.get('/api/admin/returns?list=refund_due')).refunds.find((y: any) => y.orderId === b.o.id); assert.equal(due.amountPaise, b.o.totalPaise); ok(await owner.post(`/api/admin/refunds/payment/${due.id}`, { reference: 'NEFT123456' })); assert.deepEqual(await stockOf(p), [0, 0]);
});
test('activation by hand: Red becomes Orange or Green, and the income counts it once', async () => {
  const desk = await staff(['member_orders:view', 'member_orders:confirm_payment']), small = await product(250000, 200000), kit = await product(899000, 700000), type = async (m: Member) => (await q('select type, status from members where id = $1', [m.id]))[0], events = (m: Member) => q('select kind from team_events where member_id = $1 order by id', [m.id]);
  const a = await red(), g = await red(), o = ok(await order(a.b, small, 'bank')).order, k = ok(await order(g.b, kit, 'bank')).order; assert.deepEqual(await type(a), { type: 'red', status: 'pending' }); assert.ok(ok(await desk.b.get('/api/admin/orders/member?payment=bank')).orders.some((x: any) => x.id === k.id)); refused(await confirm(clerk.b, 'member', o), 403, 'NOT_ALLOWED');
  assert.equal(ok(await confirm(desk.b, 'member', o)).result, 'confirmed'); assert.deepEqual([(await type(a)).type, await events(a)], ['orange', []]);
  const two = await Promise.all([1, 2, 3].map(() => confirm(desk.b, 'member', k))); assert.deepEqual(two.map(r => r.status).sort(), [200, 409, 409]); assert.deepEqual([(await type(g)).type, await events(g)], ['green', [{ kind: 'green' }]]);
  // A blocked member: the money goes to the list of money to give back, and nothing changes
  const b = await red(), lost = ok(await order(b.b, kit, 'bank')).order; await q(`update members set status = 'blocked', blocked_reason = 'by_admin' where id = $1`, [b.id]); assert.equal(ok(await confirm(desk.b, 'member', lost)).result, 'refund_due'); assert.deepEqual([(await type(b)).type, await events(b)], ['red', []]);
});
type Send = (b: Browser, method: string, path: string, body?: object) => Promise<{ status: number; data: any }>;
/** A second website with other settings and an empty memory. */
async function otherSite(env: Record<string, string>, work: (send: Send) => Promise<void>) {
  const port = Number(new URL(API).port) + 60, there = `http://localhost:${port}`, site = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env: { ...process.env, ...env }, stdio: 'ignore' });
  try {
    for (let i = 0; ; i++) { try { await fetch(there); break; } catch { if (i > 150) throw Error('the server did not start'); await wait(200); } }
    await work(async (b: Browser, method: string, path: string, body?: object) => { const r = await fetch(there + path, { method, body: body && JSON.stringify(body), headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...(body && { 'content-type': 'application/json' }) } }); return { status: r.status, data: await r.json() as any }; });
  } finally { site.kill(); await new Promise<void>(r => site.exitCode !== null || site.signalCode ? r() : site.once('exit', () => r())); }
}
test('without Razorpay the shop still sells, by bank transfer', () => otherSite({ RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', RAZORPAY_WEBHOOK_SECRET: '' }, async send => {
  const { settings } = (await send(owner, 'GET', at)).data; assert.deepEqual([settings.razorpay.mode, settings.missing], ['off', []]); const c = await customer(), p = await product(); ok(await c.b.put(`/api/cart/items/${p}`, { quantity: 1 })); const seen = (await send(c.b, 'POST', '/api/checkout/preview', { address: home })).data; assert.deepEqual([seen.waysToPay, seen.canOrder], [['bank'], true]);
    const body = { requestId: randomUUID(), priceType: 'MRP', totalPaise: seen.options[0].totalPaise, address: home }, no = await send(c.b, 'POST', '/api/orders', { ...body, payBy: 'razorpay' }); assert.equal(no.status, 503); const yes = await send(c.b, 'POST', '/api/orders', { ...body, payBy: 'bank' }); assert.equal(yes.status, 200, JSON.stringify(yes.data)); const o = yes.data.order;
    const done = await send(clerk.b, 'POST', `/api/admin/orders/retail/${o.id}/payment`, { password: PW, amountPaise: o.totalPaise, reference: reference() }); assert.deepEqual([done.status, done.data.result], [200, 'confirmed']);
    ok(await owner.put(at, { payment: { razorpay: true, upiQr: true, bankTransfer: false } })); assert.deepEqual((await send(owner, 'GET', at)).data.settings.missing, ['Razorpay keys', 'Razorpay webhook secret']); ok(await owner.put(at, { payment: { razorpay: true, upiQr: true, bankTransfer: true } }));
}));
test('the database itself refuses a payment that nobody confirmed', async () => {
  const c = await customer(), o = ok(await order(c.b, await product(), 'bank')).order, [a] = await q('select id from admins limit 1'), no = (sql: string, v: unknown[]) => assert.rejects(q(sql, v), (e: any) => e.constraint === 'payments_confirmed_by');
  await no(`update payments set status = 'confirmed', provider_payment_id = 'SOME123', confirmed_at = now() where order_id = $1`, [o.id]); await no(`insert into payments (order_id, provider_order_id, provider_payment_id, amount_paise, status, confirmed_at, confirmed_by) values ($1, 'order_z', 'pay_z', 1, 'confirmed', now(), $2)`, [o.id, a.id]);
  await assert.rejects(q('update plan_versions set admin_charge_bp = 9900 where id = 1'), /./);
});

// ----- Admin charge -----

test('admin charge in the income settings', async () => {
  const id = ok(await owner.post('/api/admin/plans', {})).plan.id, path = `/api/admin/plans/${id}`, set = (b: object) => owner.patch(path, b); assert.equal(ok(await owner.get(path)).plan.adminChargeBp, 0);
  for (const adminChargeBp of [-1, 1.5, 10001, null, '5']) refused(await set({ adminChargeBp }), 400, 'CHECK_DETAILS'); assert.equal(ok(await set({ adminChargeBp: 550 })).plan.adminChargeBp, 550);
  refused(await set({ tdsBp: 9600 }), 400, 'CHECK_DETAILS'); refused(await set({ tdsBp: 5000, adminChargeBp: 5001 }), 400, 'CHECK_DETAILS'); assert.deepEqual([ok(await set({ tdsBp: 5000, adminChargeBp: 5000 })).plan.adminChargeBp], [5000]); await q('delete from plan_levels where plan_version_id = $1', [id]); await q('delete from plan_versions where id = $1', [id]);
});
type P = { id: number; place: number; loginId: number; code: string };
let monday = '', spine: P, no = 0, accountNo = 60100000000000, run0 = 0, run1 = 0; const p: Record<string, P> = {}, ends = new Map<string, P>();
const W = (week: number, day = 0) => addDays(monday, week * 7 + day), midnight = (day: string) => new Date(Date.parse(`${day}T00:11:00+05:30`));
async function person(up: P, green: string, sponsor = up, side = 'L'): Promise<P> {
  const code = `ALM${7200000 + ++no}`, [m] = await q(`with l as (insert into logins (kind, login_name, password_hash) values ('member', $1, 'x') returning id), p as (insert into tree_places (parent_id, side) values ($2, $3) returning id) select l.id login, p.id place from l, p`, [code.toLowerCase(), up.place, side]);
  const [x] = await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ($1, $2, $3, $4, 'Meena Shah', '1990-01-01', $5, $6, $7, '123K', '2099-01-01', 'green', 'active', $8) returning id`, [code, m.login, sponsor.id, m.place, nextMobile(), `N${code}`, encrypt('ABCPS1234K'), `${green}T12:00:00+05:30`]);
  const { from, to } = periodOf('week', green, 7); await q(`insert into periods (kind, starts_on, ends_on) values ('week', $1, $2) on conflict do nothing`, [from, to]); const [d] = await q(`select id from periods where kind = 'week' and starts_on = $1`, [from]);
  await q(`insert into team_events (event_key, kind, place_id, member_id, period_id, period_kind, happened_at) values ('green:' || $1::bigint, 'green', $2, $1, $3, 'week', $4)`, [x.id, m.place, d.id, `${green}T12:00:00+05:30`]); return { id: x.id, place: m.place, loginId: m.login, code };
}
async function root(): Promise<P> { const r = await person(spine, W(-1)); spine = await person(spine, W(-1), spine, 'R'); return r; }
async function bring(who: P, count: number, day: string) { let last = ends.get(String(who.id)); for (let i = 0; i < count; i++) last = await person(last ?? who, day, who); ends.set(String(who.id), last!); }
async function kyc(who: P) {
  const files = [], number = String(++accountNo); for (let i = 0; i < 4; i++) files.push((await q(`insert into files (storage_key, purpose, is_private, mime_type, size_bytes, uploaded_by) values ($1, 'kyc', true, 'image/jpeg', 10, $2) returning id`, [randomUUID(), who.loginId]))[0].id);
  await q(`insert into kyc_requests (member_id, status, aadhaar_encrypted, aadhaar_last4, bank_holder, bank_name, bank_account_encrypted, bank_account_last4, bank_account_hash, ifsc, pan_file_id, aadhaar_front_file_id, aadhaar_back_file_id, passbook_file_id, nominee_name, nominee_relation, reviewed_by, reviewed_at)
    values ($1, 'approved', $2, '1111', 'Meena Shah', 'Test Bank', $3, $4, $5, 'SBIN0001234', $6, $7, $8, $9, 'Asha', 'mother', 1, now())`, [who.id, encrypt('x'), encrypt(number), number.slice(-4), fingerprint('bank-account', 'SBIN' + number), ...files]);
}
let admins: number[] = [];
const approve = (run: number) => q(`update payout_runs set status = 'approved', checked_by = $2, checked_at = now(), approved_by = $3, approved_at = now() where id = $1 and status = 'prepared'`, [run, ...admins]);
async function weekList(week: number): Promise<number> { for (let r = await prepareIncome(midnight(W(week + 1))); r; r = await prepareIncome(midnight(W(week + 1)))) { if (r.kind === 'week' && r.from === W(week)) return r.runId; await approve(r.runId); } throw Error(`no list for week ${week}`); }
const payout = async (run: number, who: P) => { const [x] = await q('select * from payouts where run_id = $1 and member_id = $2', [run, who.id]); return [...[x.earned_paise, x.held_before_paise, x.tds_paise, x.admin_charge_paise, x.nano_fee_paise, x.net_paise].map((v: number) => v / RS), x.status]; };
const book = async (code: string, runs: number[]) => (await q(`select coalesce(sum(e.amount_paise), 0)::bigint b from ledger_entries e join ledger_accounts a on a.id = e.account_id join ledger_journals j on j.id = e.journal_id where a.code = $1 and j.run_id = any($2)`, [code, runs]))[0].b / RS;

test('admin charge: 5% is kept, but never from money that waits', async () => {
  const [{ d }] = await q(`select greatest((now() at time zone 'Asia/Kolkata')::date + 62, coalesce((select max(ends_on) from periods), current_date))::text d`) as [{ d: string }]; monday = addDays(periodOf('week', addDays(d, 8), 7).to, 1); admins = [(await staff(['payouts:check'])).id, (await staff(['payouts:approve'])).id];
  const [plan] = await q(`insert into plan_versions (effective_from, green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, week_closes_on, red_valid_days, orange_upgrade_days, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, max_accounts_per_pan, max_accounts_per_mobile, tds_bp, admin_charge_bp)
    values ($1, 899000, 200000, 50000, 100000, 300000, 7, 15, 30, 100000, 10, 50000, 10, 0, 7, 7, 200, 500) returning id`, [W(-3)]); await q(`insert into plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise) select $1, level_no, name, min_pairs, coalesce(commission_bp, 300), 200000 from plan_levels where plan_version_id = 1`, [plan.id]); await q(`update plan_versions set status = 'active' where id = $1`, [plan.id]);
  const [t] = await q('select place_id place from members where id = $1', [top.id]), [free] = await q(`select n.parent place, n.on_side side from nearest_empty_place($1, 'R') n`, [t.place]), [above] = await q('select id from members where place_id = $1', [free.place]); spine = await person({ id: above.id, place: free.place, loginId: 0, code: '' }, W(-1), undefined, free.side);
  for (const k of ['a', 'nano', 'small', 'held']) p[k] = await root(); for (const k of ['a', 'nano', 'small']) await kyc(p[k]!); await bring(p.a!, 8, W(0)); await bring(p.nano!, 2, W(0)); await bring(p.small!, 1, W(0)); await bring(p.held!, 1, W(0)); await q('update members set nano_achieved_at = now() where id = any($1)', [[p.nano!.id, p.small!.id]]);
  run0 = await weekList(0); assert.deepEqual(await payout(run0, p.a!), [4000, 0, 80, 200, 0, 3720, 'ready']); assert.deepEqual(await payout(run0, p.nano!), [1000, 0, 20, 50, 500, 430, 'ready']); assert.deepEqual(await payout(run0, p.small!), [500, 0, 10, 25, 0, 465, 'ready']); assert.deepEqual(await payout(run0, p.held!), [500, 0, 0, 0, 0, 500, 'held']);
  const { run, payouts } = ok(await owner.get(`/api/admin/payouts/${run0}?search=${p.a!.code}`)); assert.equal(payouts[0].adminChargePaise, 200 * RS); const [s] = await q('select sum(admin_charge_paise)::bigint c from payouts where run_id = $1', [run0]); assert.equal(run.summary.adminChargePaise, s.c); await assert.rejects(q('update payouts set admin_charge_paise = 0 where run_id = $1 and member_id = $2', [run0, p.a!.id]), /cannot be changed/);
  await approve(run0); await kyc(p.held!); await bring(p.held!, 1, W(1)); run1 = await weekList(1); assert.deepEqual(await payout(run1, p.held!), [500, 500, 20, 50, 0, 930, 'ready']); await approve(run1); await prepareIncome(midnight(W(2)));
  // The money book: every line together is 0, and the charge has its own account
  const [c] = await q('select sum(admin_charge_paise)::bigint c from payouts where run_id = any($1)', [[run0, run1]]); assert.equal(await book('admin_charges', [run0, run1]), c.c / RS); const [x] = await q(`select coalesce(sum(amount_paise), 0)::bigint t from ledger_entries`); assert.equal(x.t, 0); const [mine] = await q('select sum(e.amount_paise)::bigint b from ledger_entries e join ledger_accounts l on l.id = e.account_id where l.member_id = $1', [p.held!.id]); assert.equal(mine.b, 930 * RS);
});
test('admin charge: on the receipt, in the statement and in the reports', async () => {
  const b = await inside(p.a!.loginId), { payouts } = ok(await b.get('/api/member/payouts')); assert.deepEqual([payouts[0].adminChargePaise, payouts[0].netPaise], [200 * RS, 3720 * RS]); const page = async (paper: string) => (await open(b, `/api/member/papers/${paper}`)).text(), text = await page(`receipt-${payouts[0].id}`); assert.match(text, /Admin charge<\/th><td class="n">− 200\.00/); assert.ok(text.includes('3,720.00'));
  const [r] = await q('select period_id id from payout_runs where id = $1', [run0]); await q(`update periods set starts_on = '2020-06-01', ends_on = '2020-06-07' where id = $1`, [r.id]); try { const s = await page('2020-06'); for (const part of ['Admin charge (₹)', '200.00', '3,720.00']) assert.ok(s.includes(part), part); } finally { await q('update periods set starts_on = $2, ends_on = $3 where id = $1', [r.id, W(0), W(0, 6)]); }
  const range = `from=${W(0)}&to=${W(0, 6)}`, i = ok(await owner.get(`/api/admin/reports/income?${range}`)); assert.equal(i.rows[0].adminChargePaise, i.totals.adminChargePaise); assert.ok(i.rows[0].adminChargePaise >= 275 * RS); const line = (await (await open(owner, `/api/admin/reports/income?${range}&format=csv`)).text()).split('\r\n'); assert.ok(line[0]!.includes('TDS,Admin charge,Nano card'));
  const tds = (await (await open(owner, `/api/admin/reports/tds?from=2020-01-01&to=2020-01-02&format=csv`)).text()).trim(); assert.match(tds, /TDS,Admin charge,Nano card,To the bank$/); const all = (await (await open(owner, `/api/admin/reports/tds?from=${W(0)}&to=${W(0, 6)}&format=csv`)).text()) + (await (await open(owner, `/api/admin/reports/tds?from=${today}&to=${today}&format=csv`)).text()); assert.match(all, new RegExp(`${p.a!.code},.*4000\\.00,80\\.00,200\\.00,0\\.00,3720\\.00`));
});

// ----- Income details -----

test('income details: every amount, for whom, when and why', async () => {
  const range = `from=${W(0)}&to=${W(1, 6)}`, get = (more = '', b = owner) => b.get(`/api/admin/reports/income-details?${range}${more}`), first = ok(await get());
  // Every page together shows every income once, and the total is the same as in the income report
  let rows = [...first.rows], next = first.next; while (next) { const r = ok(await get(`&after=${encodeURIComponent(next)}`)); assert.equal('totals' in r, false); rows = [...rows, ...r.rows]; next = r.next; }
  const [d] = await q('select count(*)::int c, sum(amount_paise)::bigint s from incomes where run_id = any($1) and not is_void', [[run0, run1]]), sum = (l: any[]) => l.reduce((t, x) => t + x.amountPaise, 0); assert.deepEqual([rows.length, sum(rows), first.totals.amountPaise], [d.c, d.s, d.s]); assert.equal(ok(await owner.get(`/api/admin/reports/income?${range}`)).totals.earnedPaise, d.s);
  // One member, one kind
  const a = ok(await get(`&member=${p.a!.code.toLowerCase()}&income=sponsor`)); assert.deepEqual([a.rows.length, a.totals.amountPaise], [8, 4000 * RS]); assert.deepEqual([a.rows[0].code, a.rows[0].name, a.rows[0].period, a.rows[0].from, a.rows[0].to, a.rows[0].income, a.rows[0].amountPaise], [p.a!.code, 'Meena Shah', 'week', W(0), W(0, 6), 'Sponsor', 500 * RS]); assert.match(a.rows[0].reason, /^Meena Shah \(ALM72\d{5}\) became Green$/); assert.ok(a.rows[0].approvedAt);
  for (const kind of ['sponsor', 'pair', 'repurchase', 'nano_bonus', 'level_bonus', 'performance_bonus']) { const r = ok(await get(`&income=${kind}`)), [w] = await q('select coalesce(sum(amount_paise), 0)::bigint s from incomes where run_id = any($1) and not is_void and kind = $2', [[run0, run1], kind]); assert.equal(r.totals.amountPaise, w.s, kind); }
  assert.ok(ok(await get('&income=pair')).rows.every((r: any) => /^\d+ pairs?/.test(r.reason))); assert.deepEqual(ok(await owner.get(`/api/admin/reports/income-details?from=${W(5)}&to=${W(6)}`)).rows, []);
  // Wrong words, too many days, an unknown member, and who may see it
  refused(await get('&income=x'), 400, 'CHECK_DETAILS'); refused(await get('&member=ALM1'), 400, 'CHECK_DETAILS'); refused(await get('&member=ALM0000000'), 404, 'NOT_FOUND'); refused(await get('&after=x'), 400, 'WRONG_PAGE'); refused(await owner.get('/api/admin/reports/income-details?from=2021-01-01&to=2021-12-01'), 400, 'TOO_MANY_DAYS');
  const look = await staff(['reports:view']), take = await staff(['reports:export']), none = await staff(['payouts:view']); ok(await get('', look.b)); refused(await get('', none.b), 403, 'NOT_ALLOWED'); refused(await get('&format=csv', look.b), 403, 'NOT_ALLOWED');
  const file = await open(take.b, `/api/admin/reports/income-details?${range}&member=${p.a!.code}&format=csv`), lines = (await file.text()).replace('\ufeff', '').trim().split('\r\n'); assert.equal(file.status, 200); assert.equal(lines[0], 'Week or month,From,To,Member ID,Name,Income,Why,Amount,Approved'); assert.equal(lines.length, 9);
  assert.deepEqual((await q(`select new_values from audit_log where action = 'report_downloaded' and admin_id = $1`, [take.id])).map(x => x.new_values.member), [p.a!.code]);
  // A list that is not approved is not in the report
  await bring(p.a!, 1, W(2)); const run2 = await weekList(2); assert.deepEqual(ok(await owner.get(`/api/admin/reports/income-details?from=${W(2)}&to=${W(2, 6)}`)).rows, []); await approve(run2);
});

// ----- Dashboard and company details -----

test('dashboard: sales minus payouts for 12 months, and the bank payments that wait', () => otherSite({}, async send => {
  const d = (await send(owner, 'GET', '/api/admin/dashboard')).data, b = d.business; assert.equal(b.months.length, 12); assert.equal(b.months.at(-1).month, today.slice(0, 7)); assert.deepEqual(b.thisMonth, b.months.at(-1)); assert.equal(new Set(b.months.map((m: any) => m.month)).size, 12); assert.ok(b.months.every((m: any) => m.leftPaise === m.salesPaise - m.payoutsPaise));
  // The same numbers, counted here from the database: paid sales without the money that was given back, and what the members got
  const month = `to_char(%s at time zone 'Asia/Kolkata', 'YYYY-MM') = '${today.slice(0, 7)}'`, [m] = await q(`select (select coalesce(sum(total_paise), 0) from orders where ${month.replace('%s', 'paid_at')})::bigint sold, (select coalesce(sum(earned_paise - nano_fee_paise - admin_charge_paise), 0) from payouts p join payout_runs r on r.id = p.run_id where r.status in ('approved', 'completed') and ${month.replace('%s', 'r.approved_at')})::bigint given`), back = ok(await owner.get(`/api/admin/reports/sales?from=${today.slice(0, 7)}-01&to=${today}&by=month`)).totals.retailRefundPaise;
  assert.ok(m.sold > 0); assert.equal(b.thisMonth.salesPaise, m.sold - back); assert.equal(b.growth.salesPaise, m.sold - back); assert.equal(b.thisMonth.payoutsPaise, m.given);
  const [w] = await q(`select count(*) filter (where kind = 'retail')::int r, count(*) filter (where kind = 'member')::int m from orders where status = 'pending' and pay_until is not null`); assert.ok(w.r > 0); assert.deepEqual([d.pending.retailBankPayments, d.pending.memberBankPayments], [w.r, w.m]);
  const some = await staff(['dashboard:view', 'retail_orders:view']), more = await staff(['dashboard:view', 'reports:view']); const x = ok(await some.b.get('/api/admin/dashboard')); assert.ok(!('business' in x)); assert.deepEqual(Object.keys(x.pending).sort(), ['retailBankPayments', 'retailOrdersToSend']); assert.ok('business' in ok(await more.b.get('/api/admin/dashboard')));
}));
test('company details: slogan, browser icon and Google map', async () => {
  const path = '/api/admin/content/company/1', shop = async (language = 'en') => { const b = new Browser(); ok(await b.post('/api/auth/language', { language })); return ok(await b.get('/api/store/content/company')).company; }, set = (b: object) => owner.patch(path, b);
  for (const googleMap of ['https://example.test/maps', 'http://maps.google.com/x', 'https://google.com.evil.test/maps/', 'https://maps.app.goo.gl/a"onload="x', 'javascript:alert(1)', '<iframe src="https://www.google.com/maps/embed?pb=1">']) refused(await set({ googleMap }), 400, 'CHECK_DETAILS'); refused(await set({ slogan: { en: '' } }), 400, 'CHECK_DETAILS'); refused(await set({ slogan: { en: 'x'.repeat(151) } }), 400, 'CHECK_DETAILS'); refused(await set({ iconId: 999999999 }), 400, 'PHOTO_NOT_FOUND');
  const photo = await sharp({ create: { width: 256, height: 256, channels: 3, background: '#0a7' } }).png().toBuffer(), up = await fetch(`${API}/api/files?purpose=content`, { method: 'POST', body: new Uint8Array(photo), headers: { 'content-type': 'image/png', cookie: `almighty_session=${owner.cookies.get('almighty_session')}` } }), { file } = await up.json() as any; assert.equal(up.status, 200);
  ok(await set({ slogan: { en: 'Grow together', hi: 'साथ बढ़ें' }, iconId: file.id, googleMap: 'https://maps.app.goo.gl/AbCd1234' })); const en = await shop(); assert.deepEqual([en.slogan, en.googleMap, 'iconId' in en], ['Grow together', 'https://maps.app.goo.gl/AbCd1234', false]); assert.equal((await fetch(API + en.iconUrl)).status, 200); assert.equal((await shop('hi')).slogan, 'साथ बढ़ें'); assert.equal((await shop('gu')).slogan, 'Grow together');
  ok(await set({ googleMap: null, slogan: null })); const gone = await shop(); assert.deepEqual([gone.slogan, gone.googleMap, gone.iconUrl], [null, null, en.iconUrl]);
});
