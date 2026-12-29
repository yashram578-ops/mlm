import { pool, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { getPlan, missingValues, planChanges, savePlan } from '@/server/plans.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'settings:view' }, async ({ id }) => {
  const plan = await getPlan(pool, id);
  return { plan, missing: missingValues(plan) };
});

export const PATCH = route({ who: 'settings:edit', body: planChanges }, ({ id, body, audit }) => transaction(async db => {
  const old = await getPlan(db, id, true);
  if (old.status !== 'draft') throw new ApiError(409, 'ALREADY_ACTIVE', 'Active settings cannot be changed. Make a new draft.');
  const next = { ...old, ...body };
  if (next.orangeMinPaise !== null && next.orangeMinPaise >= next.greenJoiningPaise) {
    throw new ApiError(400, 'CHECK_DETAILS', 'The Orange minimum must be less than the Green amount.', { fields: [{ field: 'orangeMinPaise', message: 'Must be less than the Green amount.' }] });
  }
  if (Number(next.tdsBp ?? 0) + next.adminChargeBp > 10_000) throw new ApiError(400, 'CHECK_DETAILS', 'TDS and the admin charge together cannot be more than 100%.', { fields: [{ field: 'adminChargeBp', message: 'Together with TDS it is more than 100%.' }] });
  await savePlan(db, id, body);
  const plan = await getPlan(db, id), keys = Object.keys(body) as (keyof typeof body)[];
  await audit(db, { action: 'settings_changed', entity: 'plan', entityId: id, old: Object.fromEntries(keys.map(k => [k, old[k]])), new: body });
  return { plan, missing: missingValues(plan) };
}));
