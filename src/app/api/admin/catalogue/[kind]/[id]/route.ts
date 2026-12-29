import { z } from 'zod';
import { catalogueProblem, KINDS, menuChanged, readKind, saveCatalogue } from '@/server/catalogue.ts';
import { transaction } from '@/server/db.ts';
import { changed } from '@/server/products.ts';
import { parse, route } from '@/server/route.ts';

/** Changes a category or a brand, or turns it on or off. */
export const PATCH = route({ who: 'products:edit', body: z.unknown() }, async ({ params, id, body, audit }) => {
  const kind = readKind(params.kind), changes = parse(KINDS[kind], body);
  try {
    const { now } = await transaction(async db => {
      const saved = await saveCatalogue(db, kind, id, changes);
      await audit(db, { action: 'changed', entity: kind, entityId: id, ...changed(saved.old!, saved.now) });
      return saved;
    });
    menuChanged();
    return { item: now };
  } catch (e) { throw catalogueProblem(e); }
});
