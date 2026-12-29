import { one, pool } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { takePayment } from '@/server/payments.ts';
import { isFromRazorpay, readMessage } from '@/server/razorpay.ts';
import { route } from '@/server/route.ts';

/** Razorpay tells us that money arrived. Only a message with the right signature is read. An error makes Razorpay send it again. */
export const POST = route({ who: 'everyone' }, async ({ req }) => {
  if (Number(req.headers.get('content-length') ?? 0) > 200_000) throw new ApiError(413, 'TOO_LARGE', 'This message is too long.');
  const raw = await req.text();
  if (!isFromRazorpay(raw, req.headers.get('x-razorpay-signature'))) throw new ApiError(401, 'WRONG_SIGNATURE', 'This message is not from Razorpay.');
  const m = readMessage(raw);
  if (!('paid' in m)) return { ok: true };
  const eventId = req.headers.get('x-razorpay-event-id')?.slice(0, 100) || `${m.event}:${m.paid.id}`;
  await pool.query('INSERT INTO payment_messages (event_id, payload) VALUES ($1, $2) ON CONFLICT (event_id) DO NOTHING', [eventId, JSON.stringify(m)]);
  if (await one(pool, 'SELECT 1 FROM payment_messages WHERE event_id = $1 AND processed_at IS NOT NULL', [eventId])) return { ok: true };
  await takePayment(m.providerId, m.paid);
  await pool.query('UPDATE payment_messages SET processed_at = now() WHERE event_id = $1', [eventId]);
  return { ok: true };
});
