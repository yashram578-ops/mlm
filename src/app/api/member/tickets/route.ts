import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';
import { memberTicketBody, myTicket, myTickets, ticketsQuery, writeTicket } from '@/server/tickets.ts';

/** My questions to the company, and the topics to choose from. */
export const GET = route({ who: 'member', query: ticketsQuery }, async ({ req, actor, query }) => myTickets(actor.memberId, query.before, languageOf(req, actor)));

/** A new question, or a reply to an old one. */
export const POST = route({ who: 'member', body: memberTicketBody }, async ({ req, actor, body }) => ({ ticket: await myTicket(actor.memberId, await writeTicket(actor.memberId, body), languageOf(req, actor)) }));
