import { preview, previewBody } from '@/server/checkout.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** The summary before paying: products, delivery charge, and for Orange both choices (MRP or DP). Nothing is saved. */
export const POST = route({ who: 'shopper', body: previewBody, whileSwitched: true }, async ({ req, actor, body }) => preview(actor, languageOf(req, actor), body));
