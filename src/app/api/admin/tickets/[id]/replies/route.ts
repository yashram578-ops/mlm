import { route } from '@/server/route.ts';
import { answerBody, answerTicket, openTicket } from '@/server/tickets.ts';

/** An answer, a new status, or both. */
export const POST = route({ who: 'support:edit', body: answerBody }, async ({ actor, id, body, audit }) => {
  await answerTicket(id, body, actor.adminId, audit);
  return { ticket: await openTicket(id) };
});
