import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { addressFields, byPincode, makeDefault, myAddress, type Address } from './addresses.ts';
import { say, shopMenu, type Words } from './catalogue.ts';
import { one, pool, rows, transactionAgain, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { photoUrl } from './files.ts';
import { joiningRules, requestId } from './members.ts';
import { closeUnpaid, lockProducts, settleOrder, startPayment } from './payments.ts';
import { planOn } from './plans.ts';
import type { Actor } from './session.ts';
import { CARD, MAX_PRODUCTS, MAX_QUANTITY, oneAtATime, SHOWN, type Row } from './shop.ts';
import { deliveryCharge, savedSettings, waysToPay } from './shop-settings.ts';

const number = z.int().positive();
const items = z.array(z.strictObject({ productId: number, quantity: z.int().min(1).max(MAX_QUANTITY) })).min(1).max(MAX_PRODUCTS)
  .refine(l => new Set(l.map(i => i.productId)).size === l.length, 'The same product is in the list twice.');
const wanted = {
  /** A Red person I brought in. Their products are sent here, so my own cart is not touched. */
  forMemberId: number.optional(), items: items.optional(),
  /** A saved address of mine, or a new one. */
  addressId: number.optional(), address: z.strictObject(addressFields).optional(),
};
const together = (b: { forMemberId?: number; items?: unknown }) => (b.forMemberId === undefined) === (b.items === undefined);
const ITEMS = { path: ['items'], message: 'Send the products only when buying for a new person.' };
export const previewBody = z.strictObject(wanted).refine(together, ITEMS).refine(b => !(b.addressId && b.address), { path: ['address'], message: 'Choose one address.' });
export const orderBody = z.strictObject({
  ...wanted, requestId, priceType: z.enum(['MRP', 'DP']), payBy: z.enum(['razorpay', 'upi_qr', 'bank']).default('razorpay'),
  /** The total the person saw. If it changed, nothing is ordered and the new total is shown. */
  totalPaise: number,
}).refine(together, ITEMS).refine(b => Boolean(b.addressId) !== Boolean(b.address), { path: ['address'], message: 'Choose one address.' });
type Wanted = z.output<typeof previewBody>;

// ----- Who the order is for -----

export type Buyer = { kind: 'retail' | 'member'; column: 'customer_id' | 'member_id'; id: number; name: string; mobile: string; code: string | null; type: 'red' | 'orange' | 'green' | null; mrpTotal: number; placedBy: number | null };
async function findBuyer(db: Db, actor: Actor, forMemberId: number | undefined, lock = false): Promise<Buyer> {
  if (actor.kind === 'customer') {
    if (forMemberId !== undefined) throw new ApiError(403, 'NOT_ALLOWED', 'Only members can buy for a new person.');
    const c = (await one<{ name: string; mobile: string }>(db, 'SELECT full_name AS name, mobile FROM customers WHERE id = $1', [actor.customerId]))!;
    return { kind: 'retail', column: 'customer_id', id: actor.customerId!, ...c, code: null, type: null, mrpTotal: 0, placedBy: null };
  }
  const id = forMemberId ?? actor.memberId!, other = id !== actor.memberId;
  const m = await one<Pick<Buyer, 'name' | 'mobile' | 'code' | 'type' | 'mrpTotal'> & { sponsorId: number | null; blocked: boolean }>(db, `
    SELECT full_name AS name, mobile, member_code AS code, type, mrp_total_paise AS "mrpTotal", sponsor_id AS "sponsorId", status = 'blocked' AS blocked
    FROM members WHERE id = $1 ${lock ? 'FOR SHARE' : ''}`, [id]);
  if (!m || (other && m.sponsorId !== actor.memberId)) throw notFound('This person');
  if (m.blocked) throw new ApiError(409, 'ACCOUNT_BLOCKED', other ? 'The days to pay are over for this person. Please add them again.' : 'This account is blocked.');
  if (other && m.type !== 'red') throw new ApiError(409, 'ALREADY_PAID', `${m.name} has already paid and can buy from their own account.`);
  const { sponsorId: _s, blocked: _b, ...person } = m;
  return { kind: 'member', column: 'member_id', id, ...person, placedBy: other ? actor.memberId! : null };
}

/** Where a member stands: purchases towards Green, and this month's required purchase. */
export async function standing(db: Db, b: Pick<Buyer, 'id' | 'type' | 'mrpTotal'>) {
  const rules = await joiningRules(db);
  if (!rules) throw new ApiError(409, 'JOINING_CLOSED', 'Joining has not started yet. The income settings are not active.');
  // The month uses Indian time. Delivery charges do not count as a purchase.
  const m = (await one<{ paid: number; orangeMin: number; levelMin: number | null }>(db, `
    SELECT (SELECT coalesce(sum(items_paise), 0)::bigint FROM orders WHERE member_id = $1 AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS paid,
           v.orange_monthly_min_paise AS "orangeMin", (SELECT monthly_min_paise FROM plan_levels l WHERE l.plan_version_id = v.id AND l.min_pairs <= (SELECT total_pairs FROM members WHERE id = $1) ORDER BY l.min_pairs DESC LIMIT 1) AS "levelMin"
    FROM plan_versions v WHERE v.id = ${planOn(`date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date`)}`, [b.id]))!;
  /** What it will be after buying for this much. */
  const after = (itemsPaise: number, priceType: 'MRP' | 'DP') => {
    const total = b.mrpTotal + (priceType === 'MRP' ? itemsPaise : 0), paid = m.paid + itemsPaise;
    const type = b.type === 'green' || total >= rules.greenPaise ? 'green' : b.type === 'orange' || total >= rules.orangePaise ? 'orange' : 'red';
    // The client has not given every level's minimum yet. Then it stays empty.
    const needed = type === 'orange' ? m.orangeMin : type === 'green' ? m.levelMin : null;
    return { type, neededForOrangePaise: type === 'red' ? rules.orangePaise - total : 0, neededForGreenPaise: type === 'green' ? 0 : rules.greenPaise - total,
      month: { neededPaise: needed, boughtPaise: paid, isComplete: needed === null ? null : paid >= needed } };
  };
  return { now: after(0, 'MRP'), after };
}

// ----- Products and prices -----

type Line = Row & { quantity: number; shown: boolean; gstBp: number; hsnCode: string };
async function readLines(db: Db, b: Buyer, list: Wanted['items']): Promise<Line[]> {
  const menu = await shopMenu(), columns = `${CARD}, p.gst_bp AS "gstBp", p.hsn_code AS "hsnCode", (${SHOWN}) AS shown, c.quantity`;
  const lines = list ? await rows<Line>(db, `SELECT ${columns} FROM unnest($3::bigint[], $4::int[]) WITH ORDINALITY AS c(product_id, quantity, n) JOIN products p ON p.id = c.product_id ORDER BY c.n`, [menu.categoryIds, menu.brandIds, list.map(i => i.productId), list.map(i => i.quantity)])
    : await rows<Line>(db, `SELECT ${columns} FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.${b.column} = $3 ORDER BY c.id`, [menu.categoryIds, menu.brandIds, b.id]);
  if (list && lines.length < list.length) throw notFound('This product');
  if (!lines.length) throw new ApiError(409, 'CART_EMPTY', 'Your cart is empty.');
  return lines;
}
const problemOf = (l: Line) => !l.shown ? 'NOT_SOLD' as const : l.available < l.quantity ? 'NOT_ENOUGH' as const : null;
/** Customers and Red people pay MRP, Green pays DP, and Orange chooses every time. */
const pricesFor = (b: Buyer): ('MRP' | 'DP')[] => b.type === 'green' ? ['DP'] : b.type === 'orange' ? ['MRP', 'DP'] : ['MRP'];
const sum = (lines: Line[], price: 'mrpPaise' | 'dpPaise') => lines.reduce((t, l) => t + l[price] * l.quantity, 0);

async function priceOptions(db: Db, b: Buyer, lines: Line[], stateCode: string | undefined) {
  const good = lines.filter(l => l.shown), state = b.kind === 'member' ? await standing(db, b) : undefined;
  const options = [];
  for (const priceType of pricesFor(b)) {
    const itemsPaise = sum(good, priceType === 'MRP' ? 'mrpPaise' : 'dpPaise'), deliveryPaise = stateCode ? await deliveryCharge(db, stateCode, itemsPaise) : null, after = state?.after(itemsPaise, priceType);
    const problem = after?.type === 'red' ? 'BELOW_MINIMUM' as const : stateCode && deliveryPaise === null ? 'NO_DELIVERY' as const : null;
    options.push({ priceType, itemsPaise, deliveryPaise, totalPaise: deliveryPaise === null ? null : itemsPaise + deliveryPaise, problem, ...(after && { after }) });
  }
  return options;
}

async function findAddress(db: Db, actor: Actor, b: Wanted): Promise<Omit<Address, 'id' | 'isDefault'> | undefined> {
  if (b.addressId) return myAddress(db, actor, b.addressId);
  if (!b.address) return undefined;
  const a = await byPincode(db, b.address), state = await one<{ name: string }>(db, 'SELECT name FROM states WHERE code = $1', [a.stateCode]);
  if (!state) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'address.stateCode', message: 'Choose a state.' }] });
  return { ...a, state: state.name };
}

/** Everything the summary page shows. Nothing is saved. */
export async function preview(actor: Actor, language: string, w: Wanted) {
  const [b, settings] = await Promise.all([findBuyer(pool, actor, w.forMemberId), savedSettings(pool)]);
  const [lines, address] = await Promise.all([readLines(pool, b, w.items), findAddress(pool, actor, w)]);
  const options = await priceOptions(pool, b, lines, address?.stateCode), showDp = b.type === 'orange' || b.type === 'green', waysOpen = settings.seller ? waysToPay(settings) : [];
  return {
    buyer: { name: b.name, code: b.code, type: b.type, isOther: b.placedBy !== null },
    items: lines.map(l => ({ productId: l.id, name: say(l.name, language), photoUrl: photoUrl(l.photoId), quantity: l.quantity, mrpPaise: l.mrpPaise, ...(showDp && { dpPaise: l.dpPaise }), problem: problemOf(l) })),
    options, address: address && { house: address.house, area: address.area, city: address.city, state: address.state, pincode: address.pincode },
    waysToPay: waysOpen, canBeReturned: b.kind === 'retail', canOrder: waysOpen.length > 0 && address !== undefined && lines.every(l => !problemOf(l)) && options.some(o => !o.problem),
  };
}

// ----- Placing the order -----

type Made = { id: number; orderNo: string; totalPaise: number; status: string; createdAt: Date; payUntil: Date | null };
const MADE = 'id, order_no AS "orderNo", total_paise AS "totalPaise", status, created_at AS "createdAt", pay_until AS "payUntil"';

export async function placeOrder(actor: Actor, w: z.output<typeof orderBody>) {
  const settings = await savedSettings(pool);
  if (!settings.seller || !waysToPay(settings).includes(w.payBy)) throw new ApiError(503, 'PAYMENT_NOT_AVAILABLE', 'This way to pay is not available now.');
  const order = await sameRequest(pool, actor, w.requestId) ?? await makeOrder(actor, w);
  // Razorpay is asked after saving, so nothing in the database waits for it.
  return { order: { id: order.id, orderNo: order.orderNo, totalPaise: order.totalPaise, status: order.status }, payment: order.status === 'pending' ? await startPayment(order, w.payBy) : null };
}

async function sameRequest(db: Db, actor: Actor, request: string): Promise<Made | undefined> {
  const o = await one<Made & { customerId: number | null; memberId: number | null; placedBy: number | null }>(db, `SELECT ${MADE}, customer_id AS "customerId", member_id AS "memberId", placed_by AS "placedBy" FROM orders WHERE request_id = $1`, [request]);
  if (!o) return undefined;
  if (actor.kind === 'customer' ? o.customerId !== actor.customerId : (o.placedBy ?? o.memberId) !== actor.memberId) throw new ApiError(409, 'REQUEST_USED', 'This request was already used. Please start again.');
  return o;
}

async function makeOrder(actor: Actor, w: z.output<typeof orderBody>): Promise<Made> {
  const who = await findBuyer(pool, actor, w.forMemberId);
  // A person has one unpaid order at a time. Before replacing the old one, we make sure it was not paid.
  for (const old of await rows<{ id: number }>(pool, `SELECT id FROM orders WHERE ${who.column} = $1 AND status = 'pending'`, [who.id])) {
    if (await settleOrder(old.id) === 'paid') throw new ApiError(409, 'EARLIER_ORDER_PAID', 'Your earlier order is already paid. Please check it before you order again.', { orderId: old.id });
  }
  return transactionAgain(async db => {
    await oneAtATime(db, actor);
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`orders:${who.column}:${who.id}`]);
    const same = await sameRequest(db, actor, w.requestId);
    if (same) return same;                                                                // the first tap was saved a moment ago
    const old = await rows<{ id: number }>(db, `SELECT id FROM orders WHERE ${who.column} = $1 AND status = 'pending' ORDER BY id FOR UPDATE`, [who.id]);
    const b = await findBuyer(db, actor, w.forMemberId, true), before = await readLines(db, b, w.items);
    await lockProducts(db, old.map(o => o.id), before.map(l => l.id));
    for (const o of old) await closeUnpaid(db, o.id, 'Replaced by a new order');

    const lines = await readLines(db, b, w.items), wrong = lines.filter(problemOf);
    if (wrong.length) throw new ApiError(409, 'PRODUCT_PROBLEM', 'Some products are not available now. Please check your cart.', { items: wrong.map(l => ({ productId: l.id, problem: problemOf(l), available: Math.max(0, l.available) })) });
    const a = (await findAddress(db, actor, w))!, option = (await priceOptions(db, b, lines, a.stateCode)).find(o => o.priceType === w.priceType);
    if (!option) throw new ApiError(409, 'WRONG_PRICE_TYPE', 'This price cannot be used for this order.');
    if (option.problem === 'BELOW_MINIMUM') throw new ApiError(409, 'BELOW_MINIMUM', 'Add more products to become Orange.', { neededPaise: option.after!.neededForOrangePaise });
    if (option.problem || option.totalPaise === null) throw new ApiError(409, 'NO_DELIVERY', 'We do not deliver to this state yet.');
    if (option.totalPaise !== w.totalPaise) throw new ApiError(409, 'PRICE_CHANGED', 'The total has changed. Please check it again.', { totalPaise: option.totalPaise });

    await db.query('UPDATE products p SET reserved = p.reserved + i.quantity FROM unnest($1::bigint[], $2::int[]) AS i(id, quantity) WHERE p.id = i.id', [lines.map(l => l.id), lines.map(l => l.quantity)]);
    const shipTo = { name: b.name, mobile: b.mobile, house: a.house, area: a.area, city: a.city, state: a.state, stateCode: a.stateCode, pincode: a.pincode };
    const made = await saveOrder(db, b, [b.kind, b.kind === 'retail' ? b.id : null, b.kind === 'member' ? b.id : null, b.placedBy, w.requestId, b.kind === 'retail' ? 'retail' : b.type === 'red' ? 'joining' : 'repurchase',
      option.priceType, option.itemsPaise, option.deliveryPaise, sum(lines, 'dpPaise'), JSON.stringify(shipTo)]);
    await db.query(`INSERT INTO order_items (order_id, product_id, product_name, quantity, mrp_paise, dp_paise, price_paise, gst_bp, hsn_code)
      SELECT $1, * FROM unnest($2::bigint[], $3::jsonb[], $4::int[], $5::bigint[], $6::bigint[], $7::bigint[], $8::int[], $9::text[])`,
      [made.id, lines.map(l => l.id), lines.map(l => JSON.stringify(l.name satisfies Words)), lines.map(l => l.quantity), lines.map(l => l.mrpPaise), lines.map(l => l.dpPaise),
        lines.map(l => option.priceType === 'MRP' ? l.mrpPaise : l.dpPaise), lines.map(l => l.gstBp), lines.map(l => l.hsnCode)]);
    await db.query(`INSERT INTO order_status_history (order_id, status) VALUES ($1, 'pending')`, [made.id]);
    if (w.address) await keepAddress(db, actor, b, w.address);
    return made;
  });
}

/** For example M261225-483920. It does not show how many orders we have. */
async function saveOrder(db: Db, b: Buyer, values: unknown[]): Promise<Made> {
  const day = (await one<{ d: string }>(db, `SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') AS d`))!.d;
  for (let i = 0; i < 50; i++) {
    const made = await one<Made>(db, `INSERT INTO orders (order_no, kind, customer_id, member_id, placed_by, request_id, purpose, price_type, items_paise, delivery_paise, dp_value_paise, ship_to)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (order_no) DO NOTHING RETURNING ${MADE}`, [`${b.kind === 'retail' ? 'R' : 'M'}${day}-${randomInt(100_000, 1_000_000)}`, ...values]);
    if (made) return made;
  }
  throw new Error('no free order number was found');
}

/** A new address is kept for next time, in the account of the person who gets the parcel. */
async function keepAddress(db: Db, actor: Actor, b: Buyer, typed: NonNullable<Wanted['address']>): Promise<void> {
  const a = await byPincode(db, typed), values = [b.id, a.house, a.area, a.city, a.stateCode, a.pincode];
  const known = await one<{ n: number; same: boolean }>(db, `SELECT count(*)::int AS n, coalesce(bool_or(house = $2 AND area = $3 AND city = $4 AND state_code = $5 AND pincode = $6), false) AS same FROM addresses WHERE ${b.column} = $1`, values);
  if (known!.same || known!.n >= 10) return;
  const { id } = (await one<{ id: number }>(db, `INSERT INTO addresses (${b.column}, house, area, city, state_code, pincode) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, values))!;
  if (known!.n > 0) return;
  if (b.placedBy === null) await makeDefault(db, actor, id); else await db.query('UPDATE addresses SET is_default = true WHERE id = $1', [id]);
}
