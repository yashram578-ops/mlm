import { z } from 'zod';
import { contentChanged, contentProblem, contentQuery, contentShape, contentStaff, listContent, saveContent } from '@/server/content.ts';
import { transaction } from '@/server/db.ts';
import { parse, route } from '@/server/route.ts';

/** Pages, banners, blog, newsletters and their readers, news, gallery, messages to all members, FAQs, ticket topics, reviews, company details, message words, and the sent SMS and emails. */
export const GET = route({ who: contentStaff('view'), query: contentQuery }, async ({ params, query }) => listContent(params.kind!, query));

export const POST = route({ who: contentStaff('create'), body: z.unknown() }, async ({ params, body, audit }) => {
  const kind = params.kind!, values = parse(contentShape(kind, true), body);
  try {
    const { now } = await transaction(async db => {
      const saved = await saveContent(db, kind, undefined, values);
      await audit(db, { action: 'added', entity: kind, entityId: saved.now.id, new: values });
      return saved;
    });
    contentChanged(kind, now);
    return { item: now };
  } catch (e) { throw contentProblem(e); }
});
