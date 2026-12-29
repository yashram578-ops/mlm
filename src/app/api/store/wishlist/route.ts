import { route } from '@/server/route.ts';
import { showWishlist, viewer } from '@/server/shop.ts';

export const GET = route({ who: 'customer' }, async ({ req, actor }) => showWishlist(actor.customerId, viewer(req, actor)));
