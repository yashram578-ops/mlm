import { checkRun } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'payouts:check' }, async ({ actor, id, audit }) => ({ run: await checkRun(id, actor.adminId, audit) }));
