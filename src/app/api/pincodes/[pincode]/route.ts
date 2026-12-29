import { pool, rows } from '@/server/db.ts';
import { ApiError, notFound } from '@/server/errors.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'everyone' }, async ({ params }) => {
  const pincode = params.pincode ?? '';
  if (!/^[1-9]\d{5}$/.test(pincode)) throw new ApiError(400, 'CHECK_DETAILS', 'Type a correct 6-digit pincode.');
  const list = await rows<{ area: string; city: string; stateCode: string; state: string }>(pool, `SELECT p.area, p.city, p.state_code AS "stateCode", s.name AS state
    FROM pincodes p JOIN states s ON s.code = p.state_code WHERE p.pincode = $1 ORDER BY p.area`, [pincode]);
  if (!list[0]) throw notFound('This pincode');
  const { city, stateCode, state } = list[0];
  return { pincode, city, stateCode, state, areas: list.map(p => p.area) };
});
