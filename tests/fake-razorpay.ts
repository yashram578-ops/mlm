// A pretend Razorpay for the tests. It runs only on this computer. No real money and no real account.
import { createHmac, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

type Payment = { id: string; amount: number; currency: string; status: string; method: string; order_id: string | null };
const paid = new Map<string, Payment[]>(), amounts = new Map<string, number>();
export const razorpay = { down: false, calls: 0, wrongLogin: 0 };
const right = `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')}`;

const server = createServer(async (req, res) => {
  let text = ''; for await (const part of req) text += part;
  const send = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  razorpay.calls++;
  if (razorpay.down) return send(500, { error: { code: 'SERVER_ERROR', description: 'down' } });
  if (req.headers.authorization !== right) { razorpay.wrongLogin++; return send(401, { error: { code: 'BAD_REQUEST_ERROR', description: 'login' } }); }
  const body = text ? JSON.parse(text) : {}, asked = req.url!.match(/^\/v1\/(?:orders|payments\/qr_codes)\/([^/]+)\/payments$/);
  if (asked) return send(200, { entity: 'collection', items: paid.get(asked[1]!) ?? [] });
  const isQr = req.url === '/v1/payments/qr_codes', id = `${isQr ? 'qr' : 'order'}_${randomUUID().slice(0, 14)}`, amount = isQr ? body.payment_amount : body.amount;
  if (!Number.isInteger(amount) || amount < 100 || (isQr ? body.type !== 'upi_qr' || body.usage !== 'single_use' || body.close_by * 1000 < Date.now() + 120_000 : body.currency !== 'INR' || body.receipt.length > 40)) return send(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'wrong request' } });
  amounts.set(id, amount); paid.set(id, []);
  send(200, isQr ? { id, image_url: `https://qr.example.test/${id}.png`, status: 'active' } : { id, status: 'created', amount });
});
export const startRazorpay = () => new Promise<void>(r => server.listen(Number(new URL(process.env.RAZORPAY_API!).port), 'localhost', () => r()));
export const stopRazorpay = () => new Promise<void>(r => { server.closeAllConnections(); server.close(() => r()); });

/** Somebody pays. Our website does not know it yet. */
export function payAt(providerId: string, extra: Partial<Payment> = {}): Payment {
  const p = { id: `pay_${randomUUID().slice(0, 14)}`, amount: amounts.get(providerId)!, currency: 'INR', status: 'captured', method: 'upi', order_id: providerId.startsWith('qr_') ? null : providerId, ...extra };
  paid.get(providerId)!.push(p); return p;
}
/** Razorpay's message to our website. */
export async function sendMessage(providerId: string, p: Payment, o: { event?: string; eventId?: string; secret?: string } = {}) {
  const isQr = providerId.startsWith('qr_'), raw = JSON.stringify({ entity: 'event', event: o.event ?? (isQr ? 'qr_code.credited' : 'payment.captured'), payload: { payment: { entity: { ...p, email: 'secret@example.test', contact: '+919999999999' } }, ...(isQr && { qr_code: { entity: { id: providerId } } }) } });
  const res = await fetch(`${process.env.API}/api/webhooks/razorpay`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-razorpay-event-id': o.eventId ?? randomUUID(), 'x-razorpay-signature': createHmac('sha256', o.secret ?? process.env.RAZORPAY_WEBHOOK_SECRET!).update(raw).digest('hex') } });
  return res.status;
}
