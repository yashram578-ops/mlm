import { z } from 'zod';
import { pool } from '@/server/db.ts';
import { referralCode, sideField } from '@/server/members.ts';
import { route } from '@/server/route.ts';
import { nearestPlace } from '@/server/tree.ts';

/** Everything the "Add member" page needs for one side: my link, and the nearest empty place (null = none now). */
export const GET = route({ who: 'paidMember', query: z.object({ side: sideField }) }, async ({ actor, query: { side } }) => {
  const code = referralCode(actor.loginName.toUpperCase(), side), found = await nearestPlace(pool, actor.placeId, side);
  const place = found ? { parentId: found.parentId, parentCode: found.parentCode, parentName: found.parentName, side: found.side } : null;
  return { side, link: { code, path: `/join/${code}` }, place };               // the page adds the website's address
});
