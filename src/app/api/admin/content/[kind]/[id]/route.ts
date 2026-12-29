import { z } from 'zod';
import { contentChanged, contentProblem, contentShape, contentStaff, removeContent, saveContent } from '@/server/content.ts';
import { transaction } from '@/server/db.ts';
import { changed } from '@/server/products.ts';
import { parse, route } from '@/server/route.ts';

/** Changes one, or shows or hides a review. The company details have the id 1. */
export const PATCH = route({ who: contentStaff('edit'), body: z.unknown() }, async ({ params, id, body, audit }) => {
  const kind = params.kind!, changes = parse(contentShape(kind, false), body);
  try {
    const { now } = await transaction(async db => {
      const saved = await saveContent(db, kind, id, changes);
      await audit(db, { action: 'changed', entity: kind, entityId: id, ...changed(saved.old!, saved.now) });
      return saved;
    });
    contentChanged(kind, now);
    return { item: now };
  } catch (e) { throw contentProblem(e); }
});

/** What was deleted stays in the activity log. */
export const DELETE = route({ who: contentStaff('remove') }, async ({ params, id, audit }) => {
  const kind = params.kind!;
  const old = await transaction(async db => { const o = await removeContent(db, kind, id); await audit(db, { action: 'deleted', entity: kind, entityId: id, old: o }); return o; });
  contentChanged(kind, old);
});
