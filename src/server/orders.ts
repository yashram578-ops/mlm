import { z } from 'zod';
import { say, type Words } from './catalogue.ts';
import { standing } from './checkout.ts';
import { one, pool, rows, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { photoUrl } from './files.ts';
import { lockOrder, lockProducts, MINUTES_TO_PAY, payBefore, tell } from './payments.ts';
import type { Permission } from './permissions.ts';
import type { Audit } from './route.ts';
import type { Actor } from './session.ts';
import { ownerOf } from './shop.ts';
import { listCouriers } from './shop-settings.ts';
import { asMemberCode, PAGE } from './team.ts';

// ----- For the buyer -----

export async function myOrders(actor: Actor, language: string, before: number | undefined) {
  const o = ownerOf(actor);
  const list = await rows<{ id: number; name: Words; photoId: number | null; createdAt: Date; payUntil: Date | null; status: string }>(pool, `
    SELECT o.id, o.order_no AS "orderNo", o.status, o.purpose, o.price_type AS "priceType", o.total_paise AS "totalPaise", o.created_at AS "createdAt", o.pay_until AS "payUntil", i.product_name AS name,
      (SELECT count(*)::int FROM order_items x WHERE x.order_id = o.id) AS "productCount", (SELECT file_id FROM product_images g WHERE g.product_id = i.product_id ORDER BY sort_order LIMIT 1) AS "photoId"
    FROM orders o LEFT JOIN LATERAL (SELECT product_id, product_name FROM order_items WHERE order_id = o.id ORDER BY id LIMIT 1) i ON true
    WHERE o.${o.column} = $1 AND o.id < $2 ORDER BY o.id DESC LIMIT ${PAGE + 1}`, [o.id, before ?? Number.MAX_SAFE_INTEGER]);
  const orders = list.slice(0, PAGE).map(({ name, photoId, payUntil, ...x }) => ({ ...x, firstProduct: name && say(name, language), photoUrl: photoUrl(photoId), payBefore: x.status === 'pending' ? payBefore({ ...x, payUntil }) : null }));
  return { orders, next: list.length > PAGE ? orders.at(-1)!.id : null };
}

/** My own order, or one that I placed for a new person. */
export async function orderToPay(actor: Actor, id: number) {
  if (actor.kind === 'admin') throw new ApiError(403, 'NOT_ALLOWED', 'You do not have access to this.');
  const o = await one<{ id: number; orderNo: string; totalPaise: number; createdAt: Date; payUntil: Date | null; status: string }>(pool, `SELECT id, order_no AS "orderNo", total_paise AS "totalPaise", created_at AS "createdAt", pay_until AS "payUntil", status
    FROM orders WHERE id = $1 AND ${actor.kind === 'customer' ? 'customer_id = $2' : '(member_id = $2 OR placed_by = $2)'}`, [id, actor.kind === 'customer' ? actor.customerId : actor.memberId]);
  if (!o) throw notFound('This order');
  return o;
}

type Details = {
  id: number; status: string; createdAt: Date; payUntil: Date | null; kind: 'retail' | 'member'; memberId: number | null; paidAt: Date | null; trackingNo: string | null; trackingUrl: string | null;
  items: { itemId: number; productId: number; name: Words; photoId: number | null; quantity: number; pricePaise: number; myRating: number | null }[]; history: { status: string; at: string; by: string | null; note: string | null }[];
};
/** Everything about one order in a single request to the database. */
const details = (db: Db, id: number, extra: string, joins = '') => one<Details>(db, `
  SELECT o.id, o.order_no AS "orderNo", o.kind, o.status, o.purpose, o.price_type AS "priceType", o.items_paise AS "itemsPaise", o.delivery_paise AS "deliveryPaise", o.total_paise AS "totalPaise", o.ship_to AS "shipTo",
    o.member_id AS "memberId", o.created_at AS "createdAt", o.pay_until AS "payUntil", o.paid_at AS "paidAt", k.name AS courier, k.tracking_url AS "trackingUrl", o.tracking_no AS "trackingNo",
    (SELECT json_agg(json_build_object('itemId', i.id, 'productId', i.product_id, 'name', i.product_name, 'quantity', i.quantity, 'pricePaise', i.price_paise, 'myRating', (SELECT rating FROM product_reviews r WHERE r.order_item_id = i.id),
       'photoId', (SELECT file_id FROM product_images g WHERE g.product_id = i.product_id ORDER BY sort_order LIMIT 1)) ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id) AS items,
    (SELECT json_agg(json_build_object('status', h.status, 'at', h.changed_at, 'by', a.full_name, 'note', h.note) ORDER BY h.id) FROM order_status_history h LEFT JOIN admins a ON a.id = h.changed_by WHERE h.order_id = o.id) AS history,
    v.invoice_no AS "invoiceNo", ${extra}
  FROM orders o LEFT JOIN couriers k ON k.id = o.courier_id LEFT JOIN invoices v ON v.order_id = o.id ${joins} WHERE o.id = $1`, [id]);
const withPhotos = (d: Details, language: string) => (d.items ?? []).map(({ photoId, name, ...i }) => ({ ...i, name: say(name, language), photoUrl: photoUrl(photoId) }));

export async function orderForBuyer(actor: Actor, id: number, language: string) {
  await orderToPay(actor, id);
  const d = (await details(pool, id, `(SELECT json_build_object('refundDuePaise', coalesce(sum(amount_paise) FILTER (WHERE status = 'refund_due'), 0), 'refundedPaise', coalesce(sum(amount_paise) FILTER (WHERE status = 'refunded'), 0)) FROM payments WHERE order_id = o.id) AS refund`))!;
  const { memberId, history, payUntil, ...rest } = d;
  // After paying, a member sees the new status and whether this month's purchase is complete.
  const m = d.kind === 'member' && d.paidAt ? await one<{ id: number; type: 'red' | 'orange' | 'green'; mrpTotal: number }>(pool, `SELECT id, type, mrp_total_paise AS "mrpTotal" FROM members WHERE id = $1`, [memberId]) : undefined;
  return { ...rest, items: withPhotos(d, language), history: (history ?? []).map(({ status, at }) => ({ status, at })), trackingUrl: trackingLink(d), payBefore: d.status === 'pending' ? payBefore(d) : null, minutesToPay: MINUTES_TO_PAY, payByBank: payUntil !== null, ...(m && { member: (await standing(pool, m)).now }) };
}
/** Some couriers want the number inside the link, written as {number} in the settings. */
const trackingLink = (d: Pick<Details, 'trackingUrl' | 'trackingNo'>) => d.trackingUrl && d.trackingNo ? d.trackingUrl.replace(/\{number\}|%7Bnumber%7D/i, encodeURIComponent(d.trackingNo)) : null;

// ----- For staff -----

export type OrderKind = 'retail' | 'member';
export function readKind(kind: string | undefined): OrderKind { if (kind !== 'retail' && kind !== 'member') throw notFound('This list'); return kind; }
export const orderStaff = (action: 'view' | 'edit' | 'confirm_payment') => (params: { kind?: string }): Permission => readKind(params.kind) === 'retail' ? `retail_orders:${action}` : `member_orders:${action}`;

const day = z.iso.date('Type a correct date.'), id = z.coerce.number().int().positive();
const STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] as const;
/** Search by order number, mobile number or member ID. */
export const listQuery = z.object({ search: z.string().trim().max(50).default(''), status: z.enum(STATUSES).optional(), payment: z.enum(['paid', 'unpaid', 'bank']).optional(), purpose: z.enum(['joining', 'repurchase']).optional(), from: day.optional(), to: day.optional(), before: id.optional() });

/**
 * Finds the first and last number of the chosen days, so an old month opens as fast as today.
 * Orders saved in the same moment can be a few numbers apart, so the exact time is checked too.
 */
async function idRange(table: 'orders' | 'invoices', column: 'created_at' | 'issued_at', from?: string, to?: string): Promise<{ from: number; to: number }> {
  const start = (n: string) => `($${n}::date::timestamp AT TIME ZONE 'Asia/Kolkata')`;
  const r = (await one<{ from: number | null; to: number | null }>(pool, `SELECT (SELECT id FROM ${table} WHERE ${column} >= ${start('1')} ORDER BY ${column} LIMIT 1) AS "from",
    (SELECT id FROM ${table} WHERE ${column} < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata' ORDER BY ${column} DESC LIMIT 1) AS "to"`, [from ?? '2000-01-01', to ?? '2999-01-01']))!;
  return { from: (r.from ?? Number.MAX_SAFE_INTEGER - 5000) - 1000, to: (r.to ?? -5000) + 1000 };
}
class Filters {
  values: unknown[] = []; where: string[] = ['true'];
  add(sql: string, value: unknown) { if (value !== undefined) { this.values.push(value); this.where.push(sql.replaceAll('?', `$${this.values.length}`)); } }
  async days(table: 'orders' | 'invoices', column: 'created_at' | 'issued_at', alias: string, from?: string, to?: string) {
    if (!from && !to) return;
    const range = await idRange(table, column, from, to);
    if (from) { this.add(`${alias}.id >= ?`, range.from); this.add(`${alias}.${column} >= ?::date::timestamp AT TIME ZONE 'Asia/Kolkata'`, from); }
    if (to) { this.add(`${alias}.id <= ?`, range.to); this.add(`${alias}.${column} < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`, to); }
  }
  sql = () => this.where.join(' AND ');
}

export async function listOrders(kind: OrderKind, q: z.output<typeof listQuery>) {
  const f = new Filters(), code = asMemberCode(q.search);
  f.add('o.kind = ?', kind); f.add('o.id < ?', q.before); f.add('o.status = ?', q.status); f.add('o.purpose = ?', kind === 'member' ? q.purpose : undefined);
  if (q.payment) f.where.push({ paid: 'o.paid_at IS NOT NULL', unpaid: 'o.paid_at IS NULL', bank: `o.status = 'pending' AND o.pay_until IS NOT NULL` }[q.payment]);      // bank: staff must look if the money came
  if (/^\d{10}$/.test(q.search)) f.add(kind === 'retail' ? 'o.customer_id = (SELECT id FROM customers WHERE mobile = ?)' : 'o.member_id = ANY(ARRAY(SELECT id FROM members WHERE mobile = ?))', q.search);
  else if (kind === 'member' && code) f.add('o.member_id = (SELECT id FROM members WHERE member_code = ?)', code);
  else if (q.search) f.add('o.order_no = ?', q.search.toUpperCase());
  await f.days('orders', 'created_at', 'o', q.from, q.to);
  const list = await rows<{ id: number }>(pool, `SELECT o.id, o.order_no AS "orderNo", o.status, o.purpose, o.price_type AS "priceType", o.total_paise AS "totalPaise", o.created_at AS "createdAt", o.paid_at AS "paidAt", o.pay_until AS "payUntil",
      o.ship_to->>'name' AS name, o.ship_to->>'mobile' AS mobile, o.ship_to->>'city' AS city, m.member_code AS "memberCode", m.type AS "memberType", o.tracking_no AS "trackingNo"
    FROM orders o LEFT JOIN members m ON m.id = o.member_id WHERE ${f.sql()} ORDER BY o.id DESC LIMIT ${PAGE + 1}`, f.values);
  const orders = list.slice(0, PAGE);
  return { orders, next: list.length > PAGE ? orders.at(-1)!.id : null };
}

export async function orderForStaff(db: Db, kind: OrderKind, id: number) {
  const d = await details(db, id, `coalesce(c.id, m.id) AS "buyerId", m.member_code AS "memberCode", m.type AS "memberType", p.member_code AS "placedByCode", p.full_name AS "placedByName", o.courier_id AS "courierId",
      (SELECT coalesce(json_agg(json_build_object('method', y.method, 'amountPaise', y.amount_paise, 'status', y.status, 'paymentId', y.provider_payment_id, 'at', y.confirmed_at, 'refundReference', y.refund_reference, 'confirmedBy', (SELECT full_name FROM admins WHERE id = y.confirmed_by)) ORDER BY y.id), '[]') FROM payments y WHERE y.order_id = o.id AND y.provider_payment_id IS NOT NULL) AS payments,
      (SELECT coalesce(json_agg(json_build_object('kind', e.kind, 'period', r.kind, 'from', r.starts_on, 'to', r.ends_on) ORDER BY e.id), '[]') FROM team_events e JOIN periods r ON r.id = e.period_id WHERE e.order_id = o.id) AS "countedIn",
      (SELECT coalesce(json_agg(json_build_object('id', t.id, 'status', t.status, 'reason', t.reason, 'refundPaise', t.refund_paise, 'createdAt', t.created_at) ORDER BY t.id), '[]') FROM returns t WHERE t.order_id = o.id) AS returns`,
    'LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN members m ON m.id = o.member_id LEFT JOIN members p ON p.id = o.placed_by');
  if (!d || d.kind !== kind) throw notFound('This order');
  return { ...d, items: withPhotos(d, 'en'), trackingUrl: trackingLink(d), canMoveTo: movesFrom(kind, d.status), canConfirmPayment: d.paidAt === null, couriers: (await listCouriers(db)).filter(c => c.isActive) };
}

const STEPS = ['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered'];
const movesFrom = (kind: OrderKind, status: string) => !STEPS.includes(status) ? [] : [...STEPS.filter(s => s !== status), ...(kind === 'retail' && STEPS.indexOf(status) < 2 ? ['cancelled'] : [])];
export const orderChange = z.strictObject({
  /** The status on the staff member's screen. If someone else changed it meanwhile, nothing is saved. */
  from: z.enum(STATUSES), status: z.enum(['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled']),
  courierId: z.int().positive().optional(), trackingNo: z.string().trim().min(3).max(60).regex(/^[A-Za-z0-9 _/-]+$/, 'Use only letters and numbers.').optional(),
  reason: z.string().trim().max(300).optional(),
});

export async function changeOrder(db: Db, kind: OrderKind, id: number, c: z.output<typeof orderChange>, adminId: number, audit: (db: Db, e: Audit) => Promise<void>): Promise<void> {
  const o = await lockOrder(db, id);
  if (!o || o.kind !== kind) throw notFound('This order');
  const ship = (await one<{ courierId: number | null; trackingNo: string | null }>(db, 'SELECT courier_id AS "courierId", tracking_no AS "trackingNo" FROM orders WHERE id = $1', [id]))!;
  const courierId = c.courierId ?? ship.courierId, trackingNo = c.trackingNo ?? ship.trackingNo, moves = c.status !== o.status;
  if (!moves && courierId === ship.courierId && trackingNo === ship.trackingNo) return;                  // a double tap
  if (c.from !== o.status) throw new ApiError(409, 'CHANGED_BY_OTHERS', 'Someone else has changed this order. Please open it again.', { status: o.status });
  if (o.status === 'pending') throw new ApiError(409, 'NOT_PAID', 'This order is not paid yet. It is confirmed when the money arrives.');
  if (o.status === 'cancelled') throw new ApiError(409, 'ORDER_CANCELLED', 'This order is cancelled.');
  if (moves && c.status === 'cancelled' && kind === 'member') throw new ApiError(409, 'MEMBER_ORDER', 'A paid member order cannot be cancelled, because income may depend on it.');
  if (moves && !movesFrom(kind, o.status).includes(c.status)) throw new ApiError(409, 'ALREADY_SENT', 'The parcel is already sent. Record a return instead.');
  const back = c.status === 'cancelled' || STEPS.indexOf(c.status) < STEPS.indexOf(o.status);
  if (back && (c.reason?.length ?? 0) < 3) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'reason', message: 'Write why.' }] });
  if (STEPS.indexOf(c.status) >= 2 && (!courierId || !trackingNo)) throw new ApiError(400, 'TRACKING_NEEDED', 'Choose the courier and type the tracking number first.');
  if (c.courierId && !await one(db, 'SELECT 1 FROM couriers WHERE id = $1 AND is_active', [c.courierId])) throw notFound('This courier');

  if (c.status === 'cancelled') await cancelPaid(db, id, c.reason!);
  await db.query('UPDATE orders SET status = $2, courier_id = $3, tracking_no = $4 WHERE id = $1', [id, c.status, courierId, trackingNo]);
  if (moves) {
    await db.query('INSERT INTO order_status_history (order_id, status, changed_by, note) VALUES ($1, $2, $3, $4)', [id, c.status, adminId, c.reason || null]);
    if (!back || c.status === 'cancelled') await tell(db, `order_${c.status}`, id);
  }
  await audit(db, { action: 'order_changed', entity: 'order', entityId: id, old: { status: o.status, ...ship }, new: { status: c.status, courierId, trackingNo }, reason: c.reason });
}

/** Only retail orders that are not sent yet. The products go back to stock, and the money goes to the refund list. */
async function cancelPaid(db: Db, id: number, reason: string): Promise<void> {
  if (await one(db, `SELECT 1 FROM returns WHERE order_id = $1 AND status <> 'rejected'`, [id])) throw new ApiError(409, 'HAS_RETURN', 'This order has a return. It cannot be cancelled.');
  await lockProducts(db, [id]);
  await db.query(`WITH back AS (UPDATE products p SET stock = p.stock + i.quantity FROM order_items i WHERE i.order_id = $1 AND p.id = i.product_id RETURNING p.id, i.quantity, p.stock)
    INSERT INTO stock_changes (product_id, quantity, stock_after, reason, order_id, note) SELECT id, quantity, stock, 'return', $1, $2 FROM back`, [id, `Order cancelled: ${reason}`]);
  await db.query(`UPDATE payments SET status = 'refund_due' WHERE order_id = $1 AND status = 'confirmed'`, [id]);
}

// ----- Invoices -----

/** Search by invoice number or order number. */
export const invoicesQuery = z.object({ search: z.string().trim().toUpperCase().max(50).default(''), kind: z.enum(['retail', 'member']).optional(), from: day.optional(), to: day.optional(), before: id.optional() });
export async function listInvoices(q: z.output<typeof invoicesQuery>) {
  const f = new Filters();
  f.add('v.id < ?', q.before); f.add('o.kind = ?', q.kind);
  if (q.search) f.add(/^A\d{4}-/.test(q.search) ? 'v.invoice_no = ?' : 'v.order_id = (SELECT id FROM orders WHERE order_no = ?)', q.search);
  await f.days('invoices', 'issued_at', 'v', q.from, q.to);
  const list = await rows<{ id: number }>(pool, `SELECT v.id, v.invoice_no AS "invoiceNo", v.issued_at AS "issuedAt", v.order_id AS "orderId", o.order_no AS "orderNo", o.kind, o.status AS "orderStatus", o.ship_to->>'name' AS name, s.name AS state,
      v.taxable_paise AS "taxablePaise", v.cgst_paise AS "cgstPaise", v.sgst_paise AS "sgstPaise", v.igst_paise AS "igstPaise", o.total_paise AS "totalPaise"
    FROM invoices v JOIN orders o ON o.id = v.order_id JOIN states s ON s.code = v.state_code WHERE ${f.sql()} ORDER BY v.id DESC LIMIT ${PAGE + 1}`, f.values);
  const invoices = list.slice(0, PAGE);
  return { invoices, next: list.length > PAGE ? invoices.at(-1)!.id : null };
}
