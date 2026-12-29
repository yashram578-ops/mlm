import { z } from 'zod';
import { notFound } from '@/server/errors.ts';
import { saveRefund } from '@/server/returns.ts';
import { route } from '@/server/route.ts';

const body = z.strictObject({ reference: z.string().trim().min(4, 'Type the refund number from Razorpay or the bank.').max(100) });
/** Saves that the money was given back. It does not send any money itself. */
export const POST = route({ who: 'returns:approve', body }, async ({ actor, params, id, body: b, audit }) => {
  if (params.kind !== 'return' && params.kind !== 'payment') throw notFound('This');
  await saveRefund(params.kind, id, b.reference, actor.adminId, audit);
});
