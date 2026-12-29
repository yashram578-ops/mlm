import { z } from 'zod';
import { pool } from '@/server/db.ts';
import { notFound } from '@/server/errors.ts';
import { memberId } from '@/server/members.ts';
import { route } from '@/server/route.ts';
import { findPlace, showTree, sideInTeam } from '@/server/tree.ts';

/** Without a member it starts with me. Only people in my own team can be opened. */
export const GET = route({ who: 'member', query: z.object({ member: memberId.optional() }) }, async ({ actor, query }) => {
  const place = query.member === undefined ? actor.placeId : await findPlace(pool, query.member);
  if (!await sideInTeam(pool, actor.placeId, place)) throw notFound('This person');
  const tree = await showTree(pool, place, actor.placeId);
  return { ...tree, canAddBelow: tree.canAddBelow && actor.memberType !== 'red' };
});
