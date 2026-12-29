import { z } from 'zod';
import { addressFields, addressProblem, byPincode, listAddresses, makeDefault, MAX_ADDRESSES, myAddress } from '@/server/addresses.ts';
import { one, pool, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { oneAtATime, ownerOf } from '@/server/shop.ts';

export const GET = route({ who: 'shopper' }, async ({ actor }) => { const o = ownerOf(actor); return { addresses: await listAddresses(pool, o.column, o.id) }; });

const body = z.strictObject({ ...addressFields, isDefault: z.boolean().default(false) });
export const POST = route({ who: 'shopper', body }, async ({ actor, body }) => {
  const o = ownerOf(actor);
  try {
    return await transaction(async db => {
      await oneAtATime(db, actor);
      const a = await byPincode(db, body), mine = await listAddresses(db, o.column, o.id);
      const same = mine.find(m => m.pincode === a.pincode && m.house === a.house && m.area === a.area);       // a double tap
      if (!same && mine.length >= MAX_ADDRESSES) throw new ApiError(409, 'LIST_FULL', `At most ${MAX_ADDRESSES} addresses. Delete one first.`);
      const id = same?.id ?? (await one<{ id: number }>(db, `INSERT INTO addresses (${o.column}, house, area, city, state_code, pincode) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [o.id, a.house, a.area, a.city, a.stateCode, a.pincode]))!.id;
      if (a.isDefault || !mine.length) await makeDefault(db, actor, id);
      return { address: await myAddress(db, actor, id) };
    });
  } catch (e) { throw addressProblem(e); }
});
