import { z } from 'zod';
import { addressFields, addressProblem, byPincode, listAddresses, makeDefault, myAddress } from '@/server/addresses.ts';
import { transaction } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { oneAtATime, ownerOf } from '@/server/shop.ts';

const body = z.strictObject({ ...addressFields, isDefault: z.literal(true) }).partial();
/** Old orders keep the address they were sent to. */
export const PATCH = route({ who: 'shopper', body }, async ({ actor, id, body }) => {
  try {
    return await transaction(async db => {
      await oneAtATime(db, actor);
      const a = await byPincode(db, { ...await myAddress(db, actor, id), ...body });
      await db.query('UPDATE addresses SET house = $2, area = $3, city = $4, state_code = $5, pincode = $6 WHERE id = $1', [id, a.house, a.area, a.city, a.stateCode, a.pincode]);
      if (body.isDefault) await makeDefault(db, actor, id);
      return { address: await myAddress(db, actor, id) };
    });
  } catch (e) { throw addressProblem(e); }
});

export const DELETE = route({ who: 'shopper' }, async ({ actor, id }) => transaction(async db => {
  await oneAtATime(db, actor);
  const gone = await myAddress(db, actor, id), o = ownerOf(actor);
  await db.query('DELETE FROM addresses WHERE id = $1', [id]);
  const [next] = await listAddresses(db, o.column, o.id);
  if (gone.isDefault && next) await makeDefault(db, actor, next.id);
}));
