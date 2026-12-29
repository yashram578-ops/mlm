import { z } from 'zod';
import { one, pool, transaction } from '@/server/db.ts';
import { ApiError, brokenRule } from '@/server/errors.ts';
import { requestId } from '@/server/members.ts';
import { getProduct, stockHistory } from '@/server/products.ts';
import { route } from '@/server/route.ts';
import { PAGE } from '@/server/team.ts';

const query = z.object({ before: z.coerce.number().int().positive().default(Number.MAX_SAFE_INTEGER) });
export const GET = route({ who: 'products:view', query }, async ({ id, query }) => {
  const { stock, reserved } = await getProduct(pool, id), list = await stockHistory(pool, id, query.before, PAGE), changes = list.slice(0, PAGE);
  return { stock, reserved, available: stock - reserved, changes, next: list.length > PAGE ? changes.at(-1)!.id : null };
});

const body = z.strictObject({
  requestId, quantity: z.int().min(-1_000_000).max(1_000_000).refine(n => n !== 0, 'Type how many.'),
  reason: z.enum(['purchase', 'correction']), note: z.string().trim().max(300).optional(),
}).refine(b => b.reason === 'correction' || b.quantity > 0, { path: ['quantity'], message: 'New stock must be more than 0.' })
  .refine(b => b.reason === 'purchase' || (b.note?.length ?? 0) >= 3, { path: ['note'], message: 'Write why the stock is corrected.' });

/** New stock, or a correction such as -2 for broken items. A double tap counts only once. */
export const POST = route({ who: 'products:edit', body }, async ({ actor, id, body: b, audit }) => {
  try {
    await transaction(async db => {
      const p = await getProduct(db, id, true);
      if (await one(db, 'SELECT 1 FROM stock_changes WHERE request_id = $1 AND product_id = $2', [b.requestId, id])) return;
      const after = p.stock + b.quantity;
      if (after < p.reserved) throw new ApiError(409, 'NOT_ENOUGH_STOCK', `Only ${p.stock - p.reserved} can be taken out. The others are in orders or not there.`, { available: p.stock - p.reserved });
      if (after > 2_000_000_000) throw new ApiError(400, 'CHECK_DETAILS', 'This stock is too big.');
      await db.query('UPDATE products SET stock = $2 WHERE id = $1', [id, after]);
      await db.query('INSERT INTO stock_changes (product_id, quantity, stock_after, reason, note, request_id, admin_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, b.quantity, after, b.reason, b.note || null, b.requestId, actor.adminId]);
      await audit(db, { action: 'stock_changed', entity: 'product', entityId: id, old: { stock: p.stock }, new: { stock: after }, reason: b.note });
    });
  } catch (e) { throw brokenRule(e) === 'stock_changes_request_id_key' ? new ApiError(409, 'REQUEST_USED', 'This request was already used. Please start again.') : e; }
  const { stock, reserved } = await getProduct(pool, id);
  return { stock, reserved, available: stock - reserved };
});
