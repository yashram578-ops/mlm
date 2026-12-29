import { z } from 'zod';
import { one, rows, type Db } from './db.ts';
import { ApiError, brokenRule } from './errors.ts';
import { paymentMode, webhookReady } from './razorpay.ts';

/** What is printed on invoices. The state decides between CGST + SGST and IGST. */
const seller = z.strictObject({
  name: z.string().trim().min(2).max(150), address: z.string().trim().min(5).max(300), stateCode: z.string().regex(/^\d{2}$/, 'Choose a state.'),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Type a correct GSTIN.'),
}).refine(s => s.gstin.startsWith(s.stateCode), { path: ['gstin'], message: 'The first 2 numbers of the GSTIN must be the state code.' });
const paise = z.int().min(0).max(100_000_000_00);
const holdDays = z.int().min(1).max(7);
const different = <T>(list: T[], key: (x: T) => unknown) => new Set(list.map(key)).size === list.length;

/** Every part is optional. Only the parts that are sent are changed. */
export const settingsChanges = z.strictObject({
  seller,
  /** Bank transfer: the buyer pays into a company account, and staff confirm it. The products are held for this many days. */
  payment: z.strictObject({ razorpay: z.boolean(), upiQr: z.boolean(), bankTransfer: z.boolean().optional(), bankDays: holdDays.optional() }),
  /** The whole list. An empty state means all of India. */
  deliveryRates: z.array(z.strictObject({ stateCode: z.string().regex(/^\d{2}$/).nullable(), orderFromPaise: paise, chargePaise: paise })).max(500)
    .refine(l => different(l, r => `${r.stateCode}:${r.orderFromPaise}`), 'The same state and amount is in the list twice.')
    .refine(l => l.every(r => l.some(x => x.stateCode === r.stateCode && x.orderFromPaise === 0)), 'Every state needs a charge that starts from ₹0.'),
  /** With an id: changes that courier. Without: adds one. Couriers are turned off, never deleted, because old orders need them. */
  couriers: z.array(z.strictObject({ id: z.int().positive().optional(), name: z.string().trim().min(2).max(60), isActive: z.boolean().default(true),
    trackingUrl: z.url({ protocol: /^https$/, error: 'Type a link that starts with https.' }).max(300).nullable().default(null) })).max(50),
  /** The company's own accounts. With an id: changes that one. Without: adds one. They are turned off, never deleted. */
  bankAccounts: z.array(z.strictObject({ id: z.int().positive().optional(), bankName: z.string().trim().min(2).max(100), holder: z.string().trim().min(2).max(150),
    accountNo: z.string().trim().regex(/^\d{6,18}$/, 'Type the account number, 6 to 18 numbers.'), ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Type a correct IFSC.'),
    accountType: z.enum(['current', 'savings', 'other']).default('current'), phone: z.string().trim().regex(/^\+?[0-9][0-9 -]{5,17}$/, 'Type a correct number.').nullable().default(null),
    openingPaise: z.int().min(-1_000_000_000_000).max(1_000_000_000_000).default(0), note: z.string().trim().max(300).nullable().default(null), showToBuyers: z.boolean().default(false), isActive: z.boolean().default(true) })).max(30),
  gstRates: z.array(z.strictObject({ gstBp: z.int().min(0).max(10_000), isActive: z.boolean() })).max(30).refine(l => different(l, r => r.gstBp), 'The same rate is in the list twice.'),
}).partial().refine(b => Object.keys(b).length > 0, 'Nothing to change.');

export type Seller = z.output<typeof seller>;
export type Courier = { id: number; name: string; trackingUrl: string | null; isActive: boolean };
type Saved = { seller: Seller | null; payment: { razorpay: boolean; upiQr: boolean; bankTransfer: boolean; bankDays: number } };
type Settings = Saved & { hasBank: boolean };

export async function savedSettings(db: Db): Promise<Settings> {
  const s = (await one<{ value: Partial<Saved> | null; hasBank: boolean }>(db, `SELECT (SELECT value FROM company_settings WHERE key = 'shop') AS value, EXISTS (SELECT 1 FROM company_bank_accounts WHERE is_active AND show_to_buyers) AS "hasBank"`))!;
  return { seller: s.value?.seller ?? null, payment: { razorpay: true, upiQr: false, bankTransfer: false, bankDays: 2, ...s.value?.payment }, hasBank: s.hasBank };
}
export type PayBy = 'razorpay' | 'upi_qr' | 'bank';
const payByBank = (s: Settings) => s.payment.bankTransfer && s.hasBank;
/** Bank transfer also works without Razorpay. */
export const waysToPay = (s: Settings): PayBy[] => [...(paymentMode() === 'off' ? [] : [...(s.payment.razorpay ? ['razorpay' as const] : []), ...(s.payment.upiQr ? ['upi_qr' as const] : [])]), ...(payByBank(s) ? ['bank' as const] : [])];
/** What a buyer needs for a bank transfer. */
export const accountsForBuyers = (db: Db) => rows(db, 'SELECT bank_name AS "bankName", holder, account_no AS "accountNo", ifsc, account_type AS "accountType", note FROM company_bank_accounts WHERE is_active AND show_to_buyers ORDER BY id');
export const listCouriers = (db: Db) => rows<Courier>(db, 'SELECT id, name, tracking_url AS "trackingUrl", is_active AS "isActive" FROM couriers ORDER BY name');

export async function shopSettings(db: Db) {
  const settings = await savedSettings(db), { hasBank, ...saved } = settings;
  const deliveryRates = await rows(db, 'SELECT state_code AS "stateCode", order_from_paise AS "orderFromPaise", charge_paise AS "chargePaise" FROM delivery_rates ORDER BY state_code NULLS FIRST, order_from_paise');
  const couriers = await listCouriers(db), gstRates = await rows(db, 'SELECT gst_bp AS "gstBp", is_active AS "isActive" FROM gst_rates ORDER BY gst_bp');
  const bankAccounts = await rows(db, `SELECT id, bank_name AS "bankName", holder, account_no AS "accountNo", ifsc, account_type AS "accountType", phone, opening_paise AS "openingPaise", note, show_to_buyers AS "showToBuyers", is_active AS "isActive" FROM company_bank_accounts ORDER BY id`);
  const online = paymentMode() !== 'off' || !payByBank(settings);                                  // without Razorpay the shop can still sell by bank transfer
  const missing = [...(saved.seller ? [] : ['Company name, address and GSTIN']), ...(deliveryRates.length ? [] : ['Delivery charges']), ...(saved.payment.bankTransfer && !hasBank ? ['A bank account that buyers can see'] : []), ...(paymentMode() === 'off' && online ? ['Razorpay keys'] : []), ...(webhookReady() || !online ? [] : ['Razorpay webhook secret'])];
  return { ...saved, deliveryRates, couriers, gstRates, bankAccounts, razorpay: { mode: paymentMode(), webhookReady: webhookReady() }, missing };
}

export async function saveSettings(db: Db, c: z.output<typeof settingsChanges>): Promise<void> {
  try {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('shop-settings', 0))`);
    if (c.seller || c.payment) {
      if (c.seller && !await one(db, 'SELECT 1 FROM states WHERE code = $1', [c.seller.stateCode])) throw new ApiError(400, 'WRONG_STATE', 'Choose a state from the list.');
      const old = await savedSettings(db), now: Saved = { seller: c.seller ?? old.seller, payment: { ...old.payment, ...c.payment } };
      await db.query(`INSERT INTO company_settings (key, value) VALUES ('shop', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`, [JSON.stringify(now)]);
    }
    if (c.deliveryRates) {
      await db.query('DELETE FROM delivery_rates');
      await db.query(`INSERT INTO delivery_rates (state_code, order_from_paise, charge_paise) SELECT * FROM unnest($1::text[], $2::bigint[], $3::bigint[])`,
        [c.deliveryRates.map(r => r.stateCode), c.deliveryRates.map(r => r.orderFromPaise), c.deliveryRates.map(r => r.chargePaise)]);
    }
    for (const k of c.couriers ?? []) {
      const done = k.id === undefined ? await db.query('INSERT INTO couriers (name, tracking_url, is_active) VALUES ($1, $2, $3)', [k.name, k.trackingUrl, k.isActive])
        : await db.query('UPDATE couriers SET name = $1, tracking_url = $2, is_active = $3 WHERE id = $4', [k.name, k.trackingUrl, k.isActive, k.id]);
      if (!done.rowCount) throw new ApiError(404, 'NOT_FOUND', 'This courier was not found.');
    }
    for (const a of c.bankAccounts ?? []) {
      const values = [a.bankName, a.holder, a.accountNo, a.ifsc, a.accountType, a.phone, a.openingPaise, a.note, a.showToBuyers, a.isActive];
      const done = a.id === undefined ? await db.query('INSERT INTO company_bank_accounts (bank_name, holder, account_no, ifsc, account_type, phone, opening_paise, note, show_to_buyers, is_active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', values)
        : await db.query('UPDATE company_bank_accounts SET bank_name = $1, holder = $2, account_no = $3, ifsc = $4, account_type = $5, phone = $6, opening_paise = $7, note = $8, show_to_buyers = $9, is_active = $10 WHERE id = $11', [...values, a.id]);
      if (!done.rowCount) throw new ApiError(404, 'NOT_FOUND', 'This bank account was not found.');
    }
    if (c.gstRates?.length) await db.query('INSERT INTO gst_rates (gst_bp, is_active) SELECT * FROM unnest($1::int[], $2::boolean[]) ON CONFLICT (gst_bp) DO UPDATE SET is_active = excluded.is_active',
      [c.gstRates.map(r => r.gstBp), c.gstRates.map(r => r.isActive)]);
  } catch (e) {
    const rule = brokenRule(e);
    if (rule === 'delivery_rates_state_code_fkey') throw new ApiError(400, 'WRONG_STATE', 'Choose a state from the list.');
    if (rule === 'couriers_name_key') throw new ApiError(409, 'NAME_USED', 'Another courier already has this name.');
    if (rule === 'company_bank_accounts_ifsc_account_no_key') throw new ApiError(409, 'NAME_USED', 'This bank account is already in the list.');
    throw e;
  }
}

/** A charge for the state itself is used before the all-India charge. Nothing = we do not deliver there. */
export async function deliveryCharge(db: Db, stateCode: string, itemsPaise: number): Promise<number | null> {
  const r = await one<{ charge: number }>(db, `SELECT charge_paise AS charge FROM delivery_rates WHERE (state_code = $1 OR state_code IS NULL) AND order_from_paise <= $2
    ORDER BY state_code NULLS LAST, order_from_paise DESC LIMIT 1`, [stateCode, itemsPaise]);
  return r?.charge ?? null;
}
