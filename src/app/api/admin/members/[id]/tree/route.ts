import { pool } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { findPlace, showTree } from '@/server/tree.ts';

export const GET = route({ who: 'members:view' }, async ({ id }) => {
  const { canAddBelow: _, ...tree } = await showTree(pool, await findPlace(pool, id));
  return tree;
});
