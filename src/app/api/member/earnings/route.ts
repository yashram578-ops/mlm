import { earningsOf, earningsQuery, monthEarnings } from '@/server/earnings.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** One month with the total of each income, or (with ?kind=) every entry of one income with its reason. */
export const GET = route({ who: 'member', query: earningsQuery }, async ({ req, actor, query: q }) =>
  q.kind ? earningsOf(actor.memberId, q.kind, q.before, languageOf(req, actor)) : monthEarnings(actor.memberId, q.month));
