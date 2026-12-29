import { route } from '@/server/route.ts';
import { openTicket } from '@/server/tickets.ts';

export const GET = route({ who: 'support:view' }, async ({ id }) => ({ ticket: await openTicket(id) }));
