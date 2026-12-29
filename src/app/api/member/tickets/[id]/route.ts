import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';
import { myTicket } from '@/server/tickets.ts';

export const GET = route({ who: 'member' }, async ({ req, actor, id }) => ({ ticket: await myTicket(actor.memberId, id, languageOf(req, actor)) }));
