import { reviewBody, saveReview } from '@/server/content.ts';
import { slowDown } from '@/server/limits.ts';
import { route } from '@/server/route.ts';

/** Stars and a few words about a product that I bought. Staff read it before others can see it. */
export const POST = route({ who: 'shopper', body: reviewBody }, async ({ actor, body }) => {
  await slowDown('review', actor.loginId);
  await saveReview(actor, body);
});
