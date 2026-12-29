import { z } from 'zod';
import { ownPassword } from '@/server/admins.ts';
import { one, transaction } from '@/server/db.ts';
import { ApiError, brokenRule } from '@/server/errors.ts';
import { confirmPassword } from '@/server/login.ts';
import { getPlan, missingValues, todayInIndia } from '@/server/plans.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'settings:approve', body: z.strictObject({ password: ownPassword }) }, async ({ actor, id, body, audit }) => {
  await confirmPassword(actor, body.password);
  try {
    return await transaction(async db => {
      const plan = await getPlan(db, id, true);
      if (plan.status !== 'draft') throw new ApiError(409, 'ALREADY_ACTIVE', 'These settings are already active.');
      const missing = missingValues(plan);
      if (missing.length) throw new ApiError(400, 'VALUES_MISSING', 'Some values are still empty.', { missing });
      // The very first settings may start today. Later ones start tomorrow or after, so past income never changes.
      const today = todayInIndia(), first = !(await one(db, `SELECT 1 FROM plan_versions WHERE status = 'active'`));
      if (plan.effectiveFrom < today || (!first && plan.effectiveFrom === today)) {
        throw new ApiError(400, 'DATE_TOO_EARLY', first ? 'The start date cannot be in the past.' : 'The start date must be tomorrow or later.');
      }
      await db.query(`UPDATE plan_versions SET status = 'active' WHERE id = $1`, [id]);
      const active = await getPlan(db, id);
      await audit(db, { action: 'settings_activated', entity: 'plan', entityId: id, new: active });
      return { plan: active };
    });
  } catch (e) {
    throw brokenRule(e) === 'plan_versions_active_from' ? new ApiError(409, 'DATE_USED', 'Other settings already start on this date. Choose another date.') : e;
  }
});
