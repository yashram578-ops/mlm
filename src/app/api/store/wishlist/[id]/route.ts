import { z } from 'zod';
import { one, pool, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { oneAtATime, shownProduct } from '@/server/shop.ts';

/** The heart button: saved true or false. */
export const PUT = route({ who: 'customer', body: z.strictObject({ saved: z.boolean() }) }, async ({ actor, id, body }) => {
  if (!body.saved) await pool.query('DELETE FROM wishlist_items WHERE customer_id = $1 AND product_id = $2', [actor.customerId, id]);
  else await transaction(async db => {
    await oneAtATime(db, actor);
    await shownProduct(db, id);
    if ((await one<{ n: number }>(db, 'SELECT count(*)::int AS n FROM wishlist_items WHERE customer_id = $1 AND product_id <> $2', [actor.customerId, id]))!.n >= 200) throw new ApiError(409, 'LIST_FULL', 'Your wishlist is full. Remove something first.');
    await db.query('INSERT INTO wishlist_items (customer_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [actor.customerId, id]);
  });
  return { saved: body.saved };
});
