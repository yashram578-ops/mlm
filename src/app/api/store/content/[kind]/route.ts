import { storeContent, storeQuery } from '@/server/content.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

/** Pages, blog, newsletters, news, gallery, FAQs and the company's contact details. */
export const GET = route({ who: 'everyone', query: storeQuery }, async ({ req, actor, params, query }) => storeContent(params.kind, query, languageOf(req, actor)));
