import { decideReturn, decisionBody } from '@/server/returns.ts';
import { route } from '@/server/route.ts';

export const PATCH = route({ who: 'returns:approve', body: decisionBody }, async ({ actor, id, body, audit }) => ({ return: await decideReturn(id, body, actor.adminId, audit) }));
