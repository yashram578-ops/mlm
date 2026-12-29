import { z } from 'zod';
import { catalogueProblem, KINDS, menuChanged, readKind, saveCatalogue } from '@/server/catalogue.ts';
import { transaction } from '@/server/db.ts';
import { parse, route } from '@/server/route.ts';

/** Adds a category or a brand. */
export const POST = route({ who: 'products:create', body: z.unknown() }, async ({ params, body, audit }) => {
  const kind = readKind(params.kind), changes = parse(KINDS[kind], body);
  try {
    const { now } = await transaction(async db => {
      const saved = await saveCatalogue(db, kind, undefined, changes);
      await audit(db, { action: 'added', entity: kind, entityId: saved.now.id, new: changes });
      return saved;
    });
    menuChanged();
    return { item: now };
  } catch (e) { throw catalogueProblem(e); }
});
