import { z } from 'zod';
import { one, rows, type Db } from './db.ts';
import { ApiError, brokenRule } from './errors.ts';
import { ownerOf } from './shop.ts';
import type { Actor } from './session.ts';

const text = (what: string, max: number) => z.string().trim().min(1, `Type the ${what}.`).max(max);
export const addressFields = { house: text('house and street', 200), area: text('area', 100), city: text('city', 100), stateCode: z.string().regex(/^\d{2}$/, 'Choose a state.'), pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Type a correct 6-digit pincode.') };
export type Address = { id: number; house: string; area: string; city: string; stateCode: string; state: string; pincode: string; isDefault: boolean };
export const MAX_ADDRESSES = 10;
const COLUMNS = 'a.id, a.house, a.area, a.city, a.state_code AS "stateCode", s.name AS state, a.pincode, a.is_default AS "isDefault"';

export const listAddresses = (db: Db, column: 'customer_id' | 'member_id', id: number) =>
  rows<Address>(db, `SELECT ${COLUMNS} FROM addresses a JOIN states s ON s.code = a.state_code WHERE a.${column} = $1 ORDER BY a.is_default DESC, a.id DESC`, [id]);
export async function myAddress(db: Db, actor: Actor, id: number): Promise<Address> {
  const o = ownerOf(actor), a = await one<Address>(db, `SELECT ${COLUMNS} FROM addresses a JOIN states s ON s.code = a.state_code WHERE a.id = $1 AND a.${o.column} = $2`, [id, o.id]);
  if (!a) throw new ApiError(404, 'NOT_FOUND', 'This address was not found.');
  return a;
}
/** When we know the pincode, its own city and state are used, so a parcel is not sent to the wrong state. */
export async function byPincode<T extends { pincode: string; city: string; stateCode: string }>(db: Db, a: T): Promise<T> {
  const known = await one<{ city: string; stateCode: string }>(db, 'SELECT city, state_code AS "stateCode" FROM pincodes WHERE pincode = $1 LIMIT 1', [a.pincode]);
  return known ? { ...a, ...known } : a;
}
export async function makeDefault(db: Db, actor: Actor, id: number): Promise<void> {
  const o = ownerOf(actor);
  await db.query(`UPDATE addresses SET is_default = false WHERE ${o.column} = $1 AND is_default AND id <> $2`, [o.id, id]);
  await db.query('UPDATE addresses SET is_default = true WHERE id = $1', [id]);
}
export const addressProblem = (e: unknown) => brokenRule(e) === 'addresses_state_code_fkey' ? new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'stateCode', message: 'Choose a state.' }] }) : e;
