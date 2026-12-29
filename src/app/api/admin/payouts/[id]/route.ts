import { openRun, runQuery } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'payouts:view', query: runQuery }, async ({ id, query }) => openRun(id, query));
