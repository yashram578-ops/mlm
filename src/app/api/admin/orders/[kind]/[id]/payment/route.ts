import { pool } from '@/server/db.ts';
import { confirmPassword } from '@/server/login.ts';
import { orderForStaff, orderStaff, readKind } from '@/server/orders.ts';
import { bankPayment, confirmBank } from '@/server/payments.ts';
import { route } from '@/server/route.ts';

/** The money of this order is in the company's bank account. It has its own permission, needs the password, and is written in the activity log. */
export const POST = route({ who: orderStaff('confirm_payment'), body: bankPayment }, async ({ actor, params, id, body: { password, ...b }, audit }) => {
  const kind = readKind(params.kind);
  await confirmPassword(actor, password);
  const result = await confirmBank(kind, id, b, actor.adminId, audit);
  return { result, order: await orderForStaff(pool, kind, id) };
});
