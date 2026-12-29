import { z } from 'zod';
import { slowDown } from '@/server/limits.ts';
import { orderToPay } from '@/server/orders.ts';
import { payAgain } from '@/server/payments.ts';
import { route } from '@/server/route.ts';

/** After paying, and for "Try again": asks Razorpay first. If the money arrived the order is confirmed, if not the person can pay. */
export const POST = route({ who: 'shopper', body: z.strictObject({ payBy: z.enum(['razorpay', 'upi_qr', 'bank']).default('razorpay') }) }, async ({ actor, id, body }) => {
  await slowDown('payment', actor.loginId);
  return payAgain(await orderToPay(actor, id), body.payBy);
});
