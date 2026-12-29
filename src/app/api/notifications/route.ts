import { z } from 'zod';
import { memberId } from '@/server/members.ts';
import { markRead, myMessages, unread } from '@/server/messages.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

export const GET = route({ who: 'loggedIn', query: z.object({ before: memberId.optional() }) }, async ({ req, actor, query }) => myMessages(actor, languageOf(req, actor), query.before));

const upTo = z.int().positive().optional(), body = z.strictObject({ upTo, announcementUpTo: upTo }).refine(b => b.upTo || b.announcementUpTo, 'Nothing to change.');
/** Marks everything up to this message as read. Messages to all members have their own number. A message that came in the meantime stays new. */
export const POST = route({ who: 'loggedIn', body }, async ({ actor, body }) => {
  await markRead(actor.loginId, body);
  return { unread: await unread(actor) };
});
