import { z } from 'zod';
import { one, pool, rows, transaction } from '@/server/db.ts';
import { ApiError, notFound } from '@/server/errors.ts';
import { copyPlan, getPlan } from '@/server/plans.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'settings:view' }, async () => ({
  plans: await rows(pool, `SELECT id, status, effective_from AS "effectiveFrom", created_at AS "createdAt",
    status = 'active' AND effective_from = (SELECT max(effective_from) FROM plan_versions WHERE status = 'active' AND effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date) IS TRUE AS "inUse"
    FROM plan_versions ORDER BY effective_from DESC, id DESC LIMIT 200`),
}));

export const POST = route({ who: 'settings:create', body: z.strictObject({ copyFrom: z.int().positive().optional() }) }, async ({ body, audit }) =>
  transaction(async db => {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('plan_draft', 0))`);
    if (await one(db, `SELECT 1 FROM plan_versions WHERE status = 'draft'`)) throw new ApiError(409, 'DRAFT_EXISTS', 'There is already a draft. Change that one.');
    const from = body.copyFrom ?? (await one<{ id: number }>(db, 'SELECT id FROM plan_versions ORDER BY effective_from DESC, id DESC LIMIT 1'))?.id;
    if (!from) throw notFound('A version to copy');
    await getPlan(db, from);
    const id = await copyPlan(db, from);
    await audit(db, { action: 'settings_draft_created', entity: 'plan', entityId: id, new: { copiedFrom: from } });
    return { plan: await getPlan(db, id) };
  }));
