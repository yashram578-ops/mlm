import { paperPage } from '@/server/papers.ts';
import { route, sendPage } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** A page to print or to save as a PDF: "welcome-letter", a month like "2027-01" for the statement, or "receipt-12" for the payout with the number 12. */
export const GET = route({ who: 'member' }, async ({ req, actor, params }) => sendPage(await paperPage(actor.memberId, params.paper!, languageOf(req, actor))));
