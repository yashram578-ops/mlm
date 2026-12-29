import { resultsBody, saveResults } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'payouts:edit', body: resultsBody }, async ({ id, body, audit }) => saveResults(id, body, audit));
