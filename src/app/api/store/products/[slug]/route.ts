import { route } from '@/server/route.ts';
import { showProduct, viewer } from '@/server/shop.ts';

export const GET = route({ who: 'everyone' }, async ({ req, actor, params }) => ({ product: await showProduct(params.slug ?? '', viewer(req, actor)) }));
