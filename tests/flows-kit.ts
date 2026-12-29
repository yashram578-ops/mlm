// Small helpers for tests/flows.ts: it writes down every step of a flow, what happened, and which APIs were used.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { Browser, db, ok, type Reply } from './client.ts';
import { payAt, sendMessage } from './fake-razorpay.ts';

export const PW = 'Green-Mango-42', API = process.env.API!, RS = 100;
export const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`;
export const words = (en: string, hi?: string, gu?: string) => ({ en, ...(hi && { hi }), ...(gu && { gu }) });
export const same = (got: unknown, wanted: unknown, what = '') => assert.deepEqual(got, wanted, `${what} wanted ${JSON.stringify(wanted)}, got ${JSON.stringify(got)}`);
export const yes = (value: unknown, what: string) => assert.ok(value, what);

// ----- Which APIs were used -----

type Api = { method: string; path: string; what: string; test: RegExp };
/** The list of all APIs, from the document. A flow test that misses one of them is not complete. */
export const APIS: Api[] = [...readFileSync('docs/api-list.md', 'utf8').matchAll(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \| ([^|]+) \|/gm)]
  .map(m => ({ method: m[1]!, path: m[2]!, what: m[3]!.trim(), test: new RegExp(`^${m[2]!.replace(/:\w+/g, '[^/]+')}$`) })).sort((a, b) => a.path.split(':').length - b.path.split(':').length);
let used: string[] = [];
const plain = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input)), answer = await plain(input, init);
  if (url.origin === new URL(API).origin) { const a = APIS.find(x => x.method === (init?.method ?? 'GET') && x.test.test(url.pathname)); assert.ok(a, `not in docs/api-list.md: ${init?.method} ${url.pathname}`); used.push(`${a.method} ${a.path}`); }
  return answer;
};

// ----- Flows and steps -----

type Step = { does: string; expect: string; got: string; result: 'Passed' | 'Failed'; apis: string[]; ms: number };
type Flow = { id: string; section: string; name: string; who: string; pages: string; main?: string; steps: Step[] };
export const SECTIONS: Record<string, string> = { S: 'Online store', M: 'Member portal', A: 'Super admin', B: 'Background jobs' };
export const flows: Flow[] = [];
let now: Flow;
const started = new Date();

/** One flow from the first click to the end. If a step fails, the rest of this flow is not run, and the next flow starts. */
export async function flow(id: string, name: string, who: string, pages: string, run: () => Promise<void>, main?: string): Promise<void> {
  assert.ok(!flows.some(f => f.id === id), `two flows have the number ${id}`);
  now = { id, section: SECTIONS[id[0]!]!, name, who, pages, main, steps: [] }; flows.push(now);
  try { await run(); } catch (e) { if (now.steps.at(-1)?.result !== 'Failed') now.steps.push({ does: 'Getting ready for the next step', expect: 'It works', got: text(e), result: 'Failed', apis: [], ms: 0 }); console.log(`✖ ${id} ${name}: ${now.steps.at(-1)!.does}\n    ${now.steps.at(-1)!.got}${process.env.FLOWS_STACK ? `\n${(e as Error).stack}` : ''}`); }
}
const text = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n').slice(0, 6).join(' ').slice(0, 500);
export async function step(does: string, expect: string, work: () => Promise<string>): Promise<void> {
  const start = Date.now(); used = [];
  const save = (got: string, result: Step['result']) => { now.steps.push({ does, expect, got, result, apis: [...new Set(used)], ms: Date.now() - start }); };
  try { save(await work(), 'Passed'); } catch (e) { save(text(e), 'Failed'); throw e; }
}
/** Saves everything for the Excel file and shows the totals. */
export function finish(): void {
  const all = flows.flatMap(f => f.steps), failed = flows.filter(f => !f.steps.length || f.steps.some(s => s.result === 'Failed')), seen = new Set(all.flatMap(s => s.apis)), missed = APIS.filter(a => !seen.has(`${a.method} ${a.path}`));
  if (process.env.FLOWS_RESULT) writeFileSync(process.env.FLOWS_RESULT, JSON.stringify({ startedAt: started, seconds: Math.round((Date.now() - started.getTime()) / 1000), flows, apis: APIS.map(({ method, path, what }) => ({ method, path, what })) }, null, 1));
  console.log(`\nFlows: ${flows.length}, passed ${flows.length - failed.length}, failed ${failed.length}\nSteps: ${all.length}, passed ${all.filter(s => s.result === 'Passed').length}\nAPIs used: ${seen.size} of ${APIS.length}${missed.length ? `\nNot used: ${missed.map(a => `${a.method} ${a.path}`).join(', ')}` : ''}`);
  process.exitCode = failed.length || missed.length ? 1 : 0;
}

// ----- What a person can do -----

export const refusedWith = (r: Reply, code: string): string => { assert.equal(r.code, code, `wanted the error ${code}, got ${r.status} ${JSON.stringify(r.data)}`); return `Refused: "${r.data.error.message}"`; };
const cookies = (b: Browser) => [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
/** A page or a file, such as an invoice. */
export async function open(b: Browser, path: string, body?: object) {
  const res = await fetch(API + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), headers: { cookie: cookies(b), ...(body && { 'content-type': 'application/json' }) } });
  return { status: res.status, type: res.headers.get('content-type') ?? '', name: res.headers.get('content-disposition') ?? '', text: await res.text() };
}
let shade = 10;
export async function upload(b: Browser, purpose: 'product' | 'content' | 'proof' | 'kyc'): Promise<number> {
  const photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: { r: shade++ % 256, g: 120, b: 80 } } }).jpeg().toBuffer();
  const res = await fetch(`${API}/api/files?purpose=${purpose}`, { method: 'POST', body: new Uint8Array(photo), headers: { cookie: cookies(b), 'content-type': 'image/jpeg' } }), data = await res.json() as any;
  assert.equal(res.status, 200, JSON.stringify(data)); return data.file.id;
}
/** Logs in with a one-time password and sets an own password, like the real first login. */
export async function firstLogin(name: string, oneTime: string, kind: string, own = PW): Promise<Browser> {
  const b = new Browser(); assert.equal(ok(await b.login(name, oneTime, kind)).mustChangePassword, true); ok(await b.post('/api/auth/password', { newPassword: own })); return b;
}

export const HOME = { house: '12 Rose Society', area: 'Bhadra', city: 'Ahmedabad', stateCode: '24', pincode: '380001' };
export type Placed = { order: { id: number; orderNo: string; totalPaise: number }; payment: { razorpayOrderId?: string; qrId?: string } };
/** Looks at the summary and places the order with the total that the summary shows. */
export async function place(b: Browser, o: { items?: [number, number][]; forMemberId?: number; priceType?: 'MRP' | 'DP'; address?: object; payBy?: string } = {}) {
  const list = o.items?.map(([productId, quantity]) => ({ productId, quantity }));
  if (list && !o.forMemberId) for (const i of list) ok(await b.put(`/api/cart/items/${i.productId}`, { quantity: i.quantity }));
  const more = { address: o.address ?? HOME, ...(o.forMemberId && { forMemberId: o.forMemberId, items: list }) }, seen = ok(await b.post('/api/checkout/preview', more));
  const option = seen.options.find((x: any) => x.priceType === (o.priceType ?? seen.options[0].priceType)); assert.ok(option, `there is no ${o.priceType} price`);
  const placed = ok(await b.post('/api/orders', { requestId: randomUUID(), priceType: option.priceType, totalPaise: option.totalPaise, payBy: o.payBy, ...more })) as Placed; return { ...placed, seen, option };
}
/** The person pays at the pretend Razorpay, and Razorpay tells our website. */
export async function payFor(p: Placed) { const id = p.payment.razorpayOrderId!; assert.equal(await sendMessage(id, payAt(id)), 200); }
export async function buy(b: Browser, o: Parameters<typeof place>[1] = {}) { const p = await place(b, o); await payFor(p); return p; }
