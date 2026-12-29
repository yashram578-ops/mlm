import { myPayouts, olderThan } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'member', query: olderThan }, async ({ actor, query }) => myPayouts(actor.memberId, query.before));
