import { pool, transactionAgain } from '@/server/db.ts';
import { changeOrder, orderChange, orderForStaff, orderStaff, readKind } from '@/server/orders.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: orderStaff('view') }, async ({ params, id }) => ({ order: await orderForStaff(pool, readKind(params.kind), id) }));

/** The next status, the courier and the tracking number. Payment can never be confirmed by hand. */
export const PATCH = route({ who: orderStaff('edit'), body: orderChange }, async ({ actor, params, id, body, audit }) => {
  const kind = readKind(params.kind);
  await transactionAgain(db => changeOrder(db, kind, id, body, actor.adminId, audit));
  return { order: await orderForStaff(pool, kind, id) };
});
