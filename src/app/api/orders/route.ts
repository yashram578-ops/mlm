import { z } from 'zod';
import { orderBody, placeOrder } from '@/server/checkout.ts';
import { slowDown } from '@/server/limits.ts';
import { myOrders } from '@/server/orders.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** My orders, the newest first. */
export const GET = route({ who: 'shopper', query: z.object({ before: z.coerce.number().int().positive().optional() }) }, async ({ req, actor, query }) => myOrders(actor, languageOf(req, actor), query.before));

/** Holds the stock for 30 minutes and starts the payment. The order counts only after Razorpay confirms the money. */
export const POST = route({ who: 'shopper', body: orderBody }, async ({ actor, body }) => {
  await slowDown('order', actor.loginId);
  return placeOrder(actor, body);
});
