import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from './errors.ts';

/** The secret keys are only in the server's settings. They are never saved in the database or sent to a page. */
const keys = () => { const id = process.env.RAZORPAY_KEY_ID, secret = process.env.RAZORPAY_KEY_SECRET; return id && secret ? { id, secret } : undefined; };
export const paymentMode = (): 'off' | 'test' | 'live' => { const k = keys(); return !k ? 'off' : k.id.startsWith('rzp_live_') ? 'live' : 'test'; };
export const webhookReady = () => Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
export const publicKey = () => keys()?.id ?? null;

const notNow = () => new ApiError(503, 'PAYMENT_NOT_AVAILABLE', 'Payment is not available now. Please try again in a few minutes.');

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const k = keys();
  if (!k) throw notNow();
  try {
    const res = await fetch(`${process.env.RAZORPAY_API ?? 'https://api.razorpay.com'}/v1${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(8000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString('base64')}`, 'content-type': 'application/json' },
    });
    const data = await res.json() as T & { error?: { code?: string; description?: string } };
    if (!res.ok) throw new Error(`${res.status} ${data.error?.code ?? ''} ${data.error?.description ?? ''}`);
    return data;
  } catch (e) {
    console.error('Razorpay', method, path.split('/').slice(0, 3).join('/'), e instanceof Error ? e.message : e);
    throw notNow();
  }
}

export const createOrder = (amount: number, receipt: string) => call<{ id: string }>('POST', '/orders', { amount, currency: 'INR', receipt });
/** A QR for one payment of exactly this amount. Razorpay Support must first turn this on for the account. */
export async function createQr(amount: number, orderNo: string, closeBy: Date): Promise<{ id: string; imageUrl: string }> {
  const qr = await call<{ id: string; image_url: string }>('POST', '/payments/qr_codes', {
    type: 'upi_qr', name: orderNo, usage: 'single_use', fixed_amount: true, payment_amount: amount, description: `Order ${orderNo}`, close_by: Math.floor(closeBy.getTime() / 1000) });
  return { id: qr.id, imageUrl: qr.image_url };
}

export type Paid = { id: string; amount: number; method: string | null };
type Payment = { id: string; amount: number; currency: string; status: string; method?: string };
const isPaid = (p: Payment) => p.status === 'captured' && p.currency === 'INR';
const short = (p: Payment): Paid => ({ id: p.id, amount: p.amount, method: p.method ?? null });

/** Asks Razorpay which payments really arrived. We never believe the browser. */
export async function findPaid(providerId: string): Promise<Paid[]> {
  const path = providerId.startsWith('qr_') ? `/payments/qr_codes/${providerId}/payments` : `/orders/${providerId}/payments`;
  return (await call<{ items: Payment[] }>('GET', path)).items.filter(isPaid).map(short);
}

export function isFromRazorpay(raw: string, signature: string | null): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const right = createHmac('sha256', secret).update(raw).digest('hex');
  return signature.length === right.length && timingSafeEqual(Buffer.from(signature), Buffer.from(right));
}

/** The money that arrived, or nothing when the message is about something else. */
export function readMessage(raw: string): { event: string; providerId: string; paid: Paid } | { event: string } {
  const m = JSON.parse(raw) as { event?: string; payload?: { payment?: { entity?: Payment & { order_id?: string | null } }; qr_code?: { entity?: { id?: string } } } };
  const event = String(m.event ?? ''), payment = m.payload?.payment?.entity, providerId = m.payload?.qr_code?.entity?.id ?? payment?.order_id;
  if (!['payment.captured', 'order.paid', 'qr_code.credited'].includes(event) || !payment || !providerId || !isPaid(payment)) return { event };
  return { event, providerId, paid: short(payment) };
}
