import { newsletter, newsletterBody } from '@/server/content.ts';
import { connection, slowDown } from '@/server/limits.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** Asks for the newsletter by email, or stops it with the link in an email. */
export const POST = route({ who: 'everyone', body: newsletterBody }, async ({ req, actor, body, ip }) => {
  await slowDown('newsletter', connection(ip));
  await newsletter(body, languageOf(req, actor));
});
