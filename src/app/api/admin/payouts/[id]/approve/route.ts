import { approval, decideRun } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'payouts:approve', body: approval }, async ({ actor, id, body, audit }) => ({ run: await decideRun(id, body, actor, audit) }));
