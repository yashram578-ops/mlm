import { pool } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { showCart, viewer } from '@/server/shop.ts';

/** Prices and stock are always today's, so a changed price is seen before paying. */
export const GET = route({ who: 'shopper' }, async ({ req, actor }) => showCart(pool, actor, viewer(req, actor)));
