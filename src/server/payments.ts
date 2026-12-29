import { randomBytes } from 'node:crypto';
import { one, pool, rows, transactionAgain, type Db } from './db.ts';
import { ApiError } from './errors.ts';
import { makeInvoice } from './invoices.ts';
import { openPeriod } from './periods.ts';
import { createOrder, createQr, findPaid, publicKey, type Paid } from './razorpay.ts';
import type { PayBy } from './shop-settings.ts';

/** Stock is held for an unpaid order for this long. */
export const MINUTES_TO_PAY = 30;
export const payBefore = (createdAt: Date) => new Date(createdAt.getTime() + MINUTES_TO_PAY * 60_000);

export type Order = {
  id: number; orderNo: string; kind: 'retail' | 'member'; customerId: number | null; memberId: number | null; placedBy: number | null; purpose: string; priceType: 'MRP' | 'DP'; status: string;
  itemsPaise: number; deliveryPaise: number; totalPaise: number; dpValuePaise: number; paidAt: Date | null; shipTo: { stateCode: string };
};
const ORDER = `id, order_no AS "orderNo", kind, customer_id AS "customerId", member_id AS "memberId", placed_by AS "placedBy", purpose, price_type AS "priceType", status, items_paise AS "itemsPaise",
  delivery_paise AS "deliveryPaise", total_paise AS "totalPaise", dp_value_paise AS "dpValuePaise", paid_at AS "paidAt", ship_to AS "shipTo"`;
export const lockOrder = (db: Db, id: number) => one<Order>(db, `SELECT ${ORDER} FROM orders WHERE id = $1 FOR UPDATE`, [id]);

// ----- Starting a payment -----

type ToPay = { id: number; orderNo: string; totalPaise: number; createdAt: Date };
/** What the page needs to open Razorpay or show the QR. A second try uses the same one, so nobody pays twice. */
export async function startPayment(o: ToPay, payBy: PayBy) {
  const until = payBefore(o.createdAt), prefix = payBy === 'upi_qr' ? 'qr_%' : 'order_%';
  let p = await one<{ providerId: string; imageUrl: string | null }>(pool, `SELECT provider_order_id AS "providerId", qr_image_url AS "imageUrl" FROM payments WHERE order_id = $1 AND status = 'started' AND provider_order_id LIKE $2 ORDER BY id DESC LIMIT 1`, [o.id, prefix]);
  if (!p) {
    if (payBy === 'upi_qr') {
      const soonest = new Date(Date.now() + 150_000), qr = await createQr(o.totalPaise, o.orderNo, until > soonest ? until : soonest);      // Razorpay wants at least 2 minutes
      p = { providerId: qr.id, imageUrl: qr.imageUrl };
    } else p = { providerId: (await createOrder(o.totalPaise, `${o.orderNo}-${randomBytes(4).toString('hex')}`)).id, imageUrl: null };
    await pool.query('INSERT INTO payments (order_id, provider_order_id, qr_image_url, amount_paise) VALUES ($1, $2, $3, $4)', [o.id, p.providerId, p.imageUrl, o.totalPaise]);
  }
  return { payBy, amountPaise: o.totalPaise, payBefore: until, ...(payBy === 'upi_qr' ? { qrImageUrl: p.imageUrl } : { razorpayKey: publicKey(), razorpayOrderId: p.providerId }) };
}

// ----- When money arrives -----

/** Asks Razorpay about every open payment of this order, and saves what arrived. */
export async function settleOrder(orderId: number): Promise<'paid' | 'unpaid'> {
  for (const p of await rows<{ providerId: string }>(pool, `SELECT DISTINCT provider_order_id AS "providerId" FROM payments WHERE order_id = $1 AND status = 'started'`, [orderId])) {
    for (const paid of await findPaid(p.providerId)) await takePayment(p.providerId, paid);
    await pool.query(`UPDATE payments SET checked_at = now() WHERE provider_order_id = $1 AND status = 'started'`, [p.providerId]);
  }
  return (await one<{ paid: boolean }>(pool, `SELECT paid_at IS NOT NULL AS paid FROM orders WHERE id = $1`, [orderId]))?.paid ? 'paid' : 'unpaid';
}

/**
 * Saves one payment, together with everything it changes. The same payment can arrive many times (from the
 * webhook, the page and the worker), but it is counted once. Money that cannot be used is marked for refund.
 */
export async function takePayment(providerId: string, paid: Paid): Promise<void> {
  const known = await one<{ orderId: number }>(pool, 'SELECT order_id AS "orderId" FROM payments WHERE provider_order_id = $1 LIMIT 1', [providerId]);
  if (!known) return;                                                                      // not one of our orders
  await transactionAgain(async db => {
    const o = (await lockOrder(db, known.orderId))!;                                       // the others wait here
    if (await one(db, 'SELECT 1 FROM payments WHERE provider_payment_id = $1', [paid.id])) return;
    const right = o.paidAt === null && paid.amount === o.totalPaise, used = right && await confirmOrder(db, o);
    if (!used) console.error(`Order ${o.orderNo}: a payment of ${paid.amount} paise cannot be used and must be refunded`);
    const status = used ? 'confirmed' : 'refund_due', values = [providerId, paid.id, paid.method, paid.amount, status];
    const saved = await db.query(`UPDATE payments SET provider_payment_id = $2, method = $3, amount_paise = $4, status = $5, confirmed_at = now()
      WHERE id = (SELECT id FROM payments WHERE provider_order_id = $1 AND provider_payment_id IS NULL ORDER BY id LIMIT 1)`, values);
    if (!saved.rowCount) await db.query(`INSERT INTO payments (provider_order_id, provider_payment_id, method, amount_paise, status, confirmed_at, order_id) VALUES ($1, $2, $3, $4, $5, now(), $6)`, [...values, o.id]);
  });
}

/** One step: order paid, stock taken, member status, income records, invoice. All of it is saved, or none of it. */
async function confirmOrder(db: Db, o: Order): Promise<boolean> {
  const member = o.memberId === null ? undefined : await lockPayer(db, o.memberId);
  await lockProducts(db, [o.id]);
  // A blocked member, or a Red person whose place is gone, cannot use this order any more.
  if (member && (member.status === 'blocked' || member.placeId === null)) { if (o.status === 'pending') await closeUnpaid(db, o.id, 'The member is blocked'); return false; }
  const late = o.status === 'cancelled';
  if (late && await one(db, 'SELECT 1 FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = $1 AND p.stock - p.reserved < i.quantity', [o.id])) return false;
  await db.query(`WITH sold AS (UPDATE products p SET stock = p.stock - i.quantity, reserved = p.reserved - CASE WHEN $2 THEN 0 ELSE i.quantity END FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id RETURNING p.id, i.quantity, p.stock)
    INSERT INTO stock_changes (product_id, quantity, stock_after, reason, order_id) SELECT id, -quantity, stock, 'sale', $1 FROM sold`, [o.id, late]);
  // A joining order that is paid after the person has already become Orange is a repeat purchase.
  const purpose = member ? member.type === 'red' ? 'joining' : 'repurchase' : 'retail';
  await db.query(`UPDATE orders SET status = 'confirmed', paid_at = now(), purpose = $2 WHERE id = $1`, [o.id, purpose]);
  await db.query(`INSERT INTO order_status_history (order_id, status, note) VALUES ($1, 'confirmed', $2)`, [o.id, late ? 'Paid late, opened again' : null]);
  if (o.placedBy === null) await db.query(`DELETE FROM cart_items c USING order_items i WHERE i.order_id = $1 AND c.product_id = i.product_id AND c.${o.kind === 'retail' ? 'customer_id' : 'member_id'} = $2`, [o.id, o.customerId ?? o.memberId]);
  if (member) await countPurchase(db, o, member, purpose === 'repurchase');
  await tell(db, 'order_confirmed', o.id);
  await makeInvoice(db, o);                                                                // last, because invoice numbers wait for each other
  return true;
}

type Payer = { id: number; type: 'red' | 'orange' | 'green'; status: string; placeId: number | null; mrpTotal: number };
const lockPayer = (db: Db, id: number) => one<Payer>(db, `SELECT id, type, status, place_id AS "placeId", mrp_total_paise AS "mrpTotal" FROM members WHERE id = $1 FOR NO KEY UPDATE`, [id]);

/** Red to Orange to Green, and one small record for the teams above. The income itself is calculated later. */
async function countPurchase(db: Db, o: Order, m: Payer, isRepeat: boolean): Promise<void> {
  const plan = await one<{ green: number; upgradeDays: number; closesOn: number }>(db, `SELECT green_joining_paise AS green, orange_upgrade_days AS "upgradeDays", week_closes_on AS "closesOn"
    FROM plan_versions WHERE status = 'active' AND effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY effective_from DESC LIMIT 1`);
  if (!plan) throw new Error('no active plan settings');
  const total = m.mrpTotal + (o.priceType === 'MRP' ? o.itemsPaise : 0);
  // The Orange minimum was checked when the order was placed, so a paid Red person is at least Orange.
  const type = m.type === 'green' || total >= plan.green ? 'green' : 'orange';
  await db.query(`UPDATE members SET mrp_total_paise = $2, status = 'active' ${type === m.type ? '' : type === 'green' ? `, type = 'green', green_at = now()`
    : `, type = 'orange', orange_at = now(), upgrade_deadline = (now() AT TIME ZONE 'Asia/Kolkata')::date + $3::int - 1`} WHERE id = $1`, type === 'orange' && m.type === 'red' ? [m.id, total, plan.upgradeDays] : [m.id, total]);
  const save = async (key: string, kind: 'green' | 'repurchase', dpPaise: number) => {
    const period = kind === 'green' ? 'week' as const : 'month' as const;
    await db.query(`INSERT INTO team_events (event_key, kind, place_id, member_id, order_id, dp_paise, period_id, period_kind) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [key, kind, m.placeId, m.id, o.id, dpPaise, await openPeriod(db, period, plan.closesOn), period]);
  };
  if (type === 'green' && m.type !== 'green') { await save(`green:${m.id}`, 'green', 0); await tell(db, 'became_green', o.id); }
  if (type === 'orange' && m.type === 'red') await tell(db, 'became_orange', o.id);
  if (isRepeat) await save(`repurchase:${o.id}`, 'repurchase', o.dpValuePaise);
}

/** A message for the person. The worker sends it. It is saved in the same step, so none is lost. */
export const tell = (db: Db, what: string, orderId: number, more?: { key: number; data: object }) => db.query(`INSERT INTO jobs (kind, job_key, payload) VALUES ('order_message', $1, $2) ON CONFLICT (job_key) DO NOTHING`, [`${what}:${more?.key ?? orderId}`, JSON.stringify({ message: what, orderId, data: more?.data })]);

// ----- Closing unpaid orders -----

/** Products are always locked from the smallest number up, so two orders never wait for each other. */
export const lockProducts = (db: Db, orderIds: number[], productIds: number[] = []) =>
  db.query('SELECT 1 FROM products WHERE id = ANY($1) OR id IN (SELECT product_id FROM order_items WHERE order_id = ANY($2)) ORDER BY id FOR NO KEY UPDATE', [productIds, orderIds]);

/** Gives the held stock back. The order and its products must be locked first. */
export async function closeUnpaid(db: Db, orderId: number, note: string): Promise<void> {
  const { rowCount } = await db.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`, [orderId]);
  if (!rowCount) return;
  await db.query('UPDATE products p SET reserved = p.reserved - i.quantity FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id', [orderId]);
  await db.query(`INSERT INTO order_status_history (order_id, status, note) VALUES ($1, 'cancelled', $2)`, [orderId, note]);
}

/** Worker: orders not paid in 30 minutes. Razorpay is asked once more before an order is closed. */
export async function closeLateOrders(): Promise<number> {
  let closed = 0;
  const late = await rows<{ id: number; veryLate: boolean }>(pool, `SELECT id, created_at < now() - interval '3 hours' AS "veryLate" FROM orders WHERE status = 'pending' AND created_at < now() - $1 * interval '1 minute' ORDER BY created_at LIMIT 1000`, [MINUTES_TO_PAY]);
  await someTogether(late, async o => {
    try { if (await settleOrder(o.id) === 'paid') return; }
    catch (e) { if (!o.veryLate) throw e; }                                                // Razorpay is down: wait, but do not hold stock for ever
    await transactionAgain(async db => { if ((await lockOrder(db, o.id))?.status !== 'pending') return; await lockProducts(db, [o.id]); await closeUnpaid(db, o.id, 'Not paid in time'); closed++; });
  });
  return closed;
}

/** Worker: finds payments whose message never came. New orders are asked about often, closed ones once an hour for a day. */
export async function checkWaitingPayments(): Promise<number> {
  await pool.query(`UPDATE payments SET status = 'failed' WHERE status = 'started' AND checked_at > created_at + interval '25 hours' AND created_at < now() - interval '26 hours'`);
  const waiting = await rows<{ orderId: number }>(pool, `SELECT DISTINCT p.order_id AS "orderId" FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.status = 'started' AND coalesce(p.checked_at, p.created_at) < now() - CASE WHEN o.status = 'pending' THEN interval '3 minutes' ELSE interval '1 hour' END LIMIT 1000`);
  await someTogether(waiting, async p => { await settleOrder(p.orderId); });
  return waiting.length;
}

/** Five at a time. One problem does not stop the others. */
async function someTogether<T>(list: T[], work: (x: T) => Promise<void>): Promise<void> {
  const left = [...list], errors: unknown[] = [];
  await Promise.all(Array.from({ length: 5 }, async () => { for (let x = left.shift(); x !== undefined; x = left.shift()) try { await work(x); } catch (e) { errors.push(e); if (errors.length > 20) return; } }));
  if (errors.length) throw errors[0];
}

/** "Try again" and "Check my payment" are the same button: first ask Razorpay, then offer to pay. */
export async function payAgain(o: ToPay & { status: string }, payBy: PayBy) {
  if (await settleOrder(o.id) === 'paid') return { paid: true, payment: null };
  const now = (await one<{ status: string }>(pool, 'SELECT status FROM orders WHERE id = $1', [o.id]))!.status;
  if (now !== 'pending' || payBefore(o.createdAt) < new Date()) throw new ApiError(409, 'ORDER_CLOSED', 'The time to pay for this order is over. Please order again. If you have already paid, the money is safe and we are checking it.');
  return { paid: false, payment: await startPayment(o, payBy) };
}
