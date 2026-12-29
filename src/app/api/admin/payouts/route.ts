import { listRuns, runsQuery } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'payouts:view', query: runsQuery }, async ({ query }) => listRuns(query));
