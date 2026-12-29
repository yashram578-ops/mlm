import { listReturns, recordReturn, returnBody, returnsQuery } from '@/server/returns.ts';
import { route } from '@/server/route.ts';

/** `list=returns` shows the returns. `list=refund_due` shows all money that must be given back. */
export const GET = route({ who: 'returns:view', query: returnsQuery }, async ({ query }) => listReturns(query));

/** Staff record it when a retail customer calls. Member orders cannot be returned. */
export const POST = route({ who: 'returns:create', body: returnBody }, async ({ actor, body, audit }) => ({ return: await recordReturn(body, actor.adminId, audit) }));
