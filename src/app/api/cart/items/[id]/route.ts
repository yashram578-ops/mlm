import { z } from 'zod';
import { one, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { MAX_PRODUCTS, MAX_QUANTITY, oneAtATime, ownerOf, showCart, shownProduct, viewer } from '@/server/shop.ts';

/** Sets the quantity, so tapping twice changes nothing. 0 takes the product out. Answers with the whole cart. */
export const PUT = route({ who: 'shopper', body: z.strictObject({ quantity: z.int().min(0).max(MAX_QUANTITY, `At most ${MAX_QUANTITY} of one product.`) }) }, async ({ req, actor, id, body: { quantity } }) =>
  transaction(async db => {
    const { column, id: owner } = ownerOf(actor);
    await oneAtATime(db, actor);
    if (quantity === 0) await db.query(`DELETE FROM cart_items WHERE ${column} = $1 AND product_id = $2`, [owner, id]);
    else {
      const { available } = await shownProduct(db, id);
      if (available < quantity) throw new ApiError(409, 'NOT_ENOUGH_STOCK', available > 0 ? `Only ${available} left.` : 'This product is out of stock.', { available: Math.max(0, available) });
      if ((await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM cart_items WHERE ${column} = $1 AND product_id <> $2`, [owner, id]))!.n >= MAX_PRODUCTS) throw new ApiError(409, 'CART_FULL', `At most ${MAX_PRODUCTS} different products in one order.`);
      await db.query(`INSERT INTO cart_items (${column}, product_id, quantity) VALUES ($1, $2, $3) ON CONFLICT (${column}, product_id) DO UPDATE SET quantity = excluded.quantity`, [owner, id, quantity]);
    }
    return showCart(db, actor, viewer(req, actor));
  }));
