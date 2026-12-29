import { z } from 'zod';
import { one, pool, rows, transactionAgain, type Db } from './db.ts';
import { ApiError, brokenRule, notFound } from './errors.ts';
import { requestId } from './members.ts';
import { lockOrder, tell } from './payments.ts';
import type { Audit } from './route.ts';
import { PAGE } from './team.ts';

type Log = (db: Db, e: Audit) => Promise<void>;
const id = z.coerce.number().int().positive(), reason = z.string().trim().min(3, 'Write why.').max(300);
export const returnsQuery = z.object({ list: z.enum(['returns', 'refund_due']).default('returns'), status: z.enum(['recorded', 'approved', 'rejected', 'refunded']).optional(), before: id.optional() });
export const returnBody = z.strictObject({ requestId, orderId: z.int().positive(), reason, items: z.array(z.strictObject({ itemId: z.int().positive(), quantity: z.int().min(1).max(1000) })).min(1).max(50)
  .refine(l => new Set(l.map(i => i.itemId)).size === l.length, 'The same product is in the list twice.') });
export const decisionBody = z.discriminatedUnion('decision', [
  /** The products that are good enough to sell again. The others are not added to the stock. */
  z.strictObject({ decision: z.literal('approve'), backToStock: z.array(z.int().positive()).max(50).default([]) }),
  z.strictObject({ decision: z.literal('reject'), reason }),
]);

const COLUMNS = `t.id, t.order_id AS "orderId", o.order_no AS "orderNo", o.ship_to->>'name' AS name, o.ship_to->>'mobile' AS mobile, t.reason, t.status, t.reject_reason AS "rejectReason", t.refund_reference AS "refundReference",
  t.created_at AS "createdAt", r.full_name AS "recordedBy", d.full_name AS "decidedBy", coalesce(t.refund_paise, (SELECT sum(x.quantity * i.price_paise) FROM return_items x JOIN order_items i ON i.id = x.order_item_id WHERE x.return_id = t.id))::bigint AS "refundPaise",
  (SELECT json_agg(json_build_object('itemId', i.id, 'name', i.product_name->>'en', 'quantity', x.quantity, 'backToStock', x.back_to_stock) ORDER BY i.id) FROM return_items x JOIN order_items i ON i.id = x.order_item_id WHERE x.return_id = t.id) AS items`;
const FROM = 'FROM returns t JOIN orders o ON o.id = t.order_id JOIN admins r ON r.id = t.recorded_by LEFT JOIN admins d ON d.id = t.decided_by';
const getReturn = (db: Db, returnId: number) => one(db, `SELECT ${COLUMNS} ${FROM} WHERE t.id = $1`, [returnId]);

export async function listReturns(q: z.output<typeof returnsQuery>) {
  if (q.list === 'refund_due') {                             // the oldest first: they have waited the longest
    const due = await rows(pool, `(SELECT 'return' AS kind, t.id, t.order_id AS "orderId", o.order_no AS "orderNo", o.ship_to->>'name' AS name, o.ship_to->>'mobile' AS mobile, t.refund_paise AS "amountPaise", t.decided_at AS since, 'Return approved' AS why, y.provider_payment_id AS "paymentId"
        FROM returns t JOIN orders o ON o.id = t.order_id LEFT JOIN payments y ON y.order_id = o.id AND y.status = 'confirmed' WHERE t.status = 'approved')
      UNION ALL (SELECT 'payment', y.id, o.id, o.order_no, o.ship_to->>'name', o.ship_to->>'mobile', y.amount_paise, y.confirmed_at, CASE WHEN o.status = 'cancelled' THEN 'Order cancelled' ELSE 'Paid twice' END, y.provider_payment_id
        FROM payments y JOIN orders o ON o.id = y.order_id WHERE y.status = 'refund_due') ORDER BY since LIMIT 201`);
    return { refunds: due.slice(0, 200), hasMore: due.length > 200 };
  }
  const list = await rows<{ id: number }>(pool, `SELECT ${COLUMNS} ${FROM} WHERE ($1::text IS NULL OR t.status = $1) AND t.id < $2 ORDER BY t.id DESC LIMIT ${PAGE + 1}`, [q.status ?? null, q.before ?? Number.MAX_SAFE_INTEGER]);
  const returns = list.slice(0, PAGE);
  return { returns, next: list.length > PAGE ? returns.at(-1)!.id : null };
}

export async function recordReturn(b: z.output<typeof returnBody>, adminId: number, audit: Log) {
  try {
    return await transactionAgain(async db => {
      const o = await lockOrder(db, b.orderId);
      if (!o || o.kind !== 'retail') throw notFound('This retail order');
      const same = await one<{ id: number }>(db, 'SELECT id FROM returns WHERE request_id = $1 AND order_id = $2', [b.requestId, b.orderId]);
      if (same) return getReturn(db, same.id);                                                     // a double tap
      if (!['shipped', 'out_for_delivery', 'delivered'].includes(o.status)) throw new ApiError(409, 'NOT_SENT', 'This order is not sent yet. Cancel it instead.');
      const left = await rows<{ id: number; name: string; left: number }>(db, `SELECT i.id, i.product_name->>'en' AS name, i.quantity - coalesce((SELECT sum(x.quantity) FROM return_items x JOIN returns t ON t.id = x.return_id WHERE x.order_item_id = i.id AND t.status <> 'rejected'), 0)::int AS left
        FROM order_items i WHERE i.order_id = $1`, [b.orderId]);
      for (const i of b.items) {
        const line = left.find(l => l.id === i.itemId);
        if (!line) throw notFound('This product in the order');
        if (i.quantity > line.left) throw new ApiError(409, 'TOO_MANY', `${line.name}: only ${line.left} can be returned.`, { itemId: i.itemId, left: line.left });
      }
      const { id: made } = (await one<{ id: number }>(db, 'INSERT INTO returns (order_id, reason, recorded_by, request_id) VALUES ($1, $2, $3, $4) RETURNING id', [b.orderId, b.reason, adminId, b.requestId]))!;
      await db.query('INSERT INTO return_items (return_id, order_id, order_item_id, quantity) SELECT $1, $2, * FROM unnest($3::bigint[], $4::int[])', [made, b.orderId, b.items.map(i => i.itemId), b.items.map(i => i.quantity)]);
      await audit(db, { action: 'return_recorded', entity: 'return', entityId: made, new: { orderId: b.orderId, items: b.items }, reason: b.reason });
      return getReturn(db, made);
    });
  } catch (e) { throw brokenRule(e) === 'returns_request_id_key' ? new ApiError(409, 'REQUEST_USED', 'This request was already used. Please start again.') : e; }
}

export async function decideReturn(returnId: number, b: z.output<typeof decisionBody>, adminId: number, audit: Log) {
  return transactionAgain(async db => {
    const t = await one<{ status: string; orderId: number }>(db, 'SELECT status, order_id AS "orderId" FROM returns WHERE id = $1 FOR UPDATE', [returnId]);
    if (!t) throw notFound('This return');
    const next = b.decision === 'approve' ? 'approved' : 'rejected';
    if (t.status === next) return getReturn(db, returnId);                                          // a double tap
    if (t.status !== 'recorded') throw new ApiError(409, 'ALREADY_DECIDED', `This return is already ${t.status}.`);
    if (b.decision === 'reject') {
      await db.query(`UPDATE returns SET status = 'rejected', reject_reason = $2, decided_by = $3, decided_at = now() WHERE id = $1`, [returnId, b.reason, adminId]);
      await tell(db, 'return_rejected', t.orderId, { key: returnId, data: { reason: b.reason } });                      // the customer reads this reason
    } else {
      const items = await rows<{ id: number; productId: number }>(db, 'SELECT i.id, i.product_id AS "productId" FROM return_items x JOIN order_items i ON i.id = x.order_item_id WHERE x.return_id = $1', [returnId]);
      if (b.backToStock.some(i => !items.some(x => x.id === i))) throw notFound('This product in the return');
      // The price the customer paid. The delivery charge is not given back.
      const { paise } = (await one<{ paise: number }>(db, `UPDATE returns SET status = 'approved', decided_by = $2, decided_at = now(), refund_paise = (SELECT sum(x.quantity * i.price_paise) FROM return_items x JOIN order_items i ON i.id = x.order_item_id WHERE x.return_id = $1) WHERE id = $1 RETURNING refund_paise AS paise`, [returnId, adminId]))!;
      await tell(db, 'return_approved', t.orderId, { key: returnId, data: { amount: paise } });
      await db.query('UPDATE return_items SET back_to_stock = true WHERE return_id = $1 AND order_item_id = ANY($2)', [returnId, b.backToStock]);
      await db.query('SELECT 1 FROM products WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE', [items.map(i => i.productId)]);
      await db.query(`WITH back AS (UPDATE products p SET stock = p.stock + x.quantity FROM return_items x JOIN order_items i ON i.id = x.order_item_id WHERE x.return_id = $1 AND x.back_to_stock AND p.id = i.product_id RETURNING p.id, x.quantity, p.stock)
        INSERT INTO stock_changes (product_id, quantity, stock_after, reason, order_id, admin_id) SELECT id, quantity, stock, 'return', $2, $3 FROM back`, [returnId, t.orderId, adminId]);
    }
    await audit(db, { action: `return_${next}`, entity: 'return', entityId: returnId, new: b, reason: b.decision === 'reject' ? b.reason : undefined });
    return getReturn(db, returnId);
  });
}

/** Staff give the money back in Razorpay or at the bank, and write its number here. */
export async function saveRefund(kind: 'return' | 'payment', refundId: number, reference: string, adminId: number, audit: Log): Promise<void> {
  const table = kind === 'return' ? 'returns' : 'payments', due = kind === 'return' ? 'approved' : 'refund_due';
  await transactionAgain(async db => {
    const r = await one<{ status: string; reference: string | null; orderId: number }>(db, `SELECT status, refund_reference AS reference, order_id AS "orderId" FROM ${table} WHERE id = $1 FOR UPDATE`, [refundId]);
    if (!r) throw notFound('This refund');
    if (r.status === 'refunded' && r.reference === reference) return;                               // a double tap
    if (r.status !== due) throw new ApiError(409, 'NOTHING_TO_REFUND', r.status === 'refunded' ? 'This money was already given back.' : 'There is no money to give back here.');
    await db.query(`UPDATE ${table} SET status = 'refunded', refund_reference = $2, refunded_by = $3, refunded_at = now() WHERE id = $1`, [refundId, reference, adminId]);
    await audit(db, { action: 'refund_saved', entity: kind, entityId: refundId, new: { orderId: r.orderId, reference } });
  });
}
