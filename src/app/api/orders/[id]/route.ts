import { orderForBuyer } from '@/server/orders.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

export const GET = route({ who: 'shopper' }, async ({ req, actor, id }) => ({ order: await orderForBuyer(actor, id, languageOf(req, actor)) }));
