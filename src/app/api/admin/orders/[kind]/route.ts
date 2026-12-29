import { listOrders, listQuery, orderStaff, readKind } from '@/server/orders.ts';
import { route } from '@/server/route.ts';

/** Retail and member orders are two lists, and each has its own permission. */
export const GET = route({ who: orderStaff('view'), query: listQuery }, async ({ params, query }) => listOrders(readKind(params.kind), query));
