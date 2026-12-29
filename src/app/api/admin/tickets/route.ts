import { route } from '@/server/route.ts';
import { listTickets, staffTicketsQuery } from '@/server/tickets.ts';

export const GET = route({ who: 'support:view', query: staffTicketsQuery }, async ({ query }) => listTickets(query));
