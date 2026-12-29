import { z } from 'zod';
import { remember } from './cache.ts';
import { dataLine, headLine, type Column } from './csv.ts';
import { one, pool, rows, transaction, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { taxLines, type Line } from './invoices.ts';
import { addDays, indiaToday } from './periods.ts';
import type { Permission } from './permissions.ts';
import { decrypt } from './secret.ts';
import { asMemberCode, PAGE } from './team.ts';

/** Every report is described once here. The screen shows it page by page, and the download has the same columns and rows. */
const day = z.iso.date('Type a correct date.');
const KINDS = ['sponsor', 'pair', 'repurchase', 'nano_bonus', 'level_bonus', 'performance_bonus'] as const;
export const reportQuery = z.object({ format: z.literal('csv').optional(), from: day.optional(), to: day.optional(), after: z.string().max(80).optional(), by: z.enum(['day', 'month']).default('day'), income: z.enum(KINDS).optional(), member: z.string().trim().regex(/^(alm)?\d{7}$/i, 'Type a member ID.').optional(), kind: z.enum(['received', 'refunded', 'paid_out']).default('received'),
  type: z.enum(['red', 'orange', 'green']).optional(), status: z.enum(['pending', 'active', 'blocked']).optional(), team: z.string().trim().regex(/^(alm)?\d{7}$/i, 'Type a member ID.').optional() });
type Query = z.output<typeof reportQuery> & { from: string; to: string; full: boolean; mobile: boolean };
type Row = Record<string, unknown>;
type Page = { rows: Row[]; next: string | null };
type Report = { view: Permission; download: Permission; days?: number; columns: (q: Query) => Column[]; page: (q: Query, after: string | undefined, size: number) => Promise<Page>; totals?: (q: Query) => Promise<Row>; batch?: number };

const cols = (as: Column['as'], c: Record<string, string>): Column[] => Object.entries(c).map(([key, title]) => ({ key, title, as }));
/** From the start of the first day until the end of the last day, in Indian time. */
const within = (c: string, a = 1) => `${c} >= $${a}::date::timestamp AT TIME ZONE 'Asia/Kolkata' AND ${c} < ($${a + 1}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`;
/** Where the last page ended: an exact time and a number, such as "2027-01-31 10:15:00.123456+00_52". */
function cursor(after: string | undefined, parts: number): string[] | undefined {
  if (after === undefined) return undefined;
  const p = after.split('_');
  if (p.length !== parts || !p.slice(1).every(x => /^\d{1,15}$/.test(x)) || !(/^\d{1,15}$/.test(p[0]!) || /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?[+-]\d\d(:\d\d)?$/.test(p[0]!))) throw new ApiError(400, 'WRONG_PAGE', 'Please open the list again.');
  return p;
}
/** One row more than needed is read, to know if there is another page. */
const cut = (list: (Row & { cursor: string })[], size: number): Page => ({ next: list.length > size ? list[size - 1]!.cursor : null, rows: list.slice(0, size).map(({ cursor: _, ...r }) => r) });
const addUp = (list: Row[], columns: Column[]): Row => Object.fromEntries(columns.filter(c => c.as === 'money' || c.as === 'number').map(c => [c.key, list.reduce((t, r) => t + Number(r[c.key] ?? 0), 0)]));
/** Adding up many orders may take longer than a normal page. */
const slow = <T>(work: (db: Db) => Promise<T>) => transaction(async db => { await db.query('SET LOCAL statement_timeout = 20000'); return work(db); });

// ----- Sales -----

const SALES = [...cols('text', { period: 'Date' }), ...cols('number', { retailOrders: 'Retail orders' }), ...cols('money', { retailPaise: 'Retail sales', retailDeliveryPaise: 'Retail delivery', retailRefundPaise: 'Retail refunds' }),
  ...cols('number', { joiningOrders: 'Joining orders' }), ...cols('money', { joiningPaise: 'Joining sales' }), ...cols('number', { repurchaseOrders: 'Repurchase orders' }), ...cols('money', { repurchasePaise: 'Repurchase sales', memberDeliveryPaise: 'Member delivery', totalPaise: 'Total received' })];
/** The start of the Indian day. India never changes its clock, so this simple way is right, and nearly twice as fast with lakhs of orders. */
const INDIA_DAY = `date_bin('1 day', paid_at, '2000-01-01 00:00+05:30')`;
/** Every paid order on the day it was paid, and every refund on the day it was sent. A second payment by mistake is not a sale. */
const sales = (q: Query) => remember(`report:sales:${q.from}:${q.to}:${q.by}`, 60, () => slow(db => rows<Row>(db, `
  WITH paid AS (SELECT (${INDIA_DAY} AT TIME ZONE 'Asia/Kolkata')::date AS d, purpose, count(*)::int AS n, sum(items_paise)::bigint AS items, sum(total_paise - items_paise)::bigint AS delivery FROM orders WHERE ${within('paid_at')} GROUP BY ${INDIA_DAY}, purpose),
    back AS (SELECT (at AT TIME ZONE 'Asia/Kolkata')::date AS d, sum(paise)::bigint AS paise FROM (
      SELECT refunded_at AS at, refund_paise AS paise FROM returns WHERE ${within('refunded_at')}
      UNION ALL SELECT * FROM (SELECT DISTINCT ON (o.id) p.refunded_at, p.amount_paise FROM payments p JOIN orders o ON o.id = p.order_id AND o.status = 'cancelled' AND o.paid_at IS NOT NULL WHERE ${within('p.refunded_at')} ORDER BY o.id, p.id) x) y GROUP BY 1),
    days AS (SELECT d, sum(n) FILTER (WHERE purpose = 'retail') AS rn, sum(items) FILTER (WHERE purpose = 'retail') AS ri, sum(delivery) FILTER (WHERE purpose = 'retail') AS rd, 0 AS back, sum(n) FILTER (WHERE purpose = 'joining') AS jn, sum(items) FILTER (WHERE purpose = 'joining') AS ji,
        sum(n) FILTER (WHERE purpose = 'repurchase') AS pn, sum(items) FILTER (WHERE purpose = 'repurchase') AS pi, sum(delivery) FILTER (WHERE purpose <> 'retail') AS md, sum(items + delivery) AS t FROM paid GROUP BY d
      UNION ALL SELECT d, 0, 0, 0, paise, 0, 0, 0, 0, 0, 0 FROM back)
  SELECT to_char(d, $3) AS period, coalesce(sum(rn), 0)::int AS "retailOrders", coalesce(sum(ri), 0)::bigint AS "retailPaise", coalesce(sum(rd), 0)::bigint AS "retailDeliveryPaise", coalesce(sum(back), 0)::bigint AS "retailRefundPaise", coalesce(sum(jn), 0)::int AS "joiningOrders",
    coalesce(sum(ji), 0)::bigint AS "joiningPaise", coalesce(sum(pn), 0)::int AS "repurchaseOrders", coalesce(sum(pi), 0)::bigint AS "repurchasePaise", coalesce(sum(md), 0)::bigint AS "memberDeliveryPaise", coalesce(sum(t), 0)::bigint AS "totalPaise" FROM days GROUP BY 1 ORDER BY 1`,
  [q.from, q.to, q.by === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM'])));

// ----- Income -----

const INCOME = [...cols('text', { kind: 'Week or month' }), ...cols('day', { from: 'From', to: 'To' }), ...cols('number', { members: 'Members' }), ...cols('money', { sponsor: 'Sponsor income', pair: 'Pair income', repurchase: 'Repurchase income', nano_bonus: 'Nano bonus', level_bonus: 'Level bonus', performance_bonus: 'Performance bonus',
  earnedPaise: 'Total income', tdsPaise: 'TDS', adminChargePaise: 'Admin charge', nanoFeePaise: 'Nano card', toPayPaise: 'To pay', waitForKycPaise: 'Waiting for KYC', lostPaise: 'Above the weekly limit' })];
/** Only approved lists count. Their totals were saved when they were made, so this never has to add up lakhs of incomes. */
const income = async (q: Query) => (await rows<{ kind: string; from: string; to: string; summary: Row & { byKind: Row } }>(pool, `SELECT p.kind, p.starts_on AS "from", p.ends_on AS "to", r.summary FROM payout_runs r JOIN periods p ON p.id = r.period_id
  WHERE r.status IN ('approved', 'completed') AND NOT r.is_empty AND p.ends_on BETWEEN $1 AND $2 ORDER BY p.ends_on, p.kind`, [q.from, q.to])).map(({ summary: { byKind, ...s }, ...r }) => Object.fromEntries(INCOME.map(c => [c.key, ({ ...s, ...byKind, ...r } as Row)[c.key] ?? 0])));

// ----- Income details: every income of every member -----

const NAMES: Record<(typeof KINDS)[number], string> = { sponsor: 'Sponsor', pair: 'Pair', repurchase: 'Repurchase', nano_bonus: 'Nano card bonus', level_bonus: 'Level bonus', performance_bonus: 'Performance bonus' };
const DETAILS = [...cols('text', { period: 'Week or month' }), ...cols('day', { from: 'From', to: 'To' }), ...cols('text', { code: 'Member ID', name: 'Name', income: 'Income', reason: 'Why' }), ...cols('money', { amountPaise: 'Amount' }), ...cols('time', { approvedAt: 'Approved' })];
type Entry = { cursor: string; kind: (typeof KINDS)[number]; reason: { pairs?: number; lostPaise?: number; matchedPaise?: number; commissionBp?: number; left?: number; right?: number; level?: string }; otherCode: string | null; otherName: string | null } & Row;
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;
function why({ kind, reason: r, otherCode, otherName }: Entry): string {
  if (kind === 'sponsor') return `${otherName} (${otherCode}) became Green`;
  if (kind === 'pair') return `${r.pairs} ${r.pairs === 1 ? 'pair' : 'pairs'}${r.lostPaise ? `. ${rupees(r.lostPaise)} is above the weekly limit and is not paid` : ''}`;
  if (kind === 'repurchase') return `${r.commissionBp! / 100}% of ${rupees(r.matchedPaise!)} on the smaller side`;
  if (kind === 'nano_bonus') return `${r.left} nano card members on the left and ${r.right} on the right`;
  return kind === 'level_bonus' ? `Reached the level ${r.level}` : '';
}
/** The same weeks and months as in the income report, so both have the same total. */
const LISTS = `SELECT r.id FROM payout_runs r JOIN periods p ON p.id = r.period_id WHERE r.status IN ('approved', 'completed') AND NOT r.is_empty AND p.ends_on BETWEEN $1 AND $2`;
async function incomeOf(q: Query): Promise<number | null> {
  if (!q.member) return null;
  const m = await one<{ id: number }>(pool, 'SELECT id FROM members WHERE member_code = $1', [asMemberCode(q.member)]);
  if (!m) throw notFound('This member');
  return m.id;
}
async function incomeDetails(q: Query, after: string | undefined, size: number): Promise<Page> {
  const c = cursor(after, 2), values: unknown[] = [q.from, q.to], add = (v: unknown) => `$${values.push(v)}`, member = await incomeOf(q);
  const where = `${member === null ? '' : `AND member_id = ${add(member)}`} ${q.income ? `AND kind = ${add(q.income)}` : ''} ${c ? `AND (run_id, id) > (${add(c[0])}::bigint, ${add(c[1])}::bigint)` : ''}`;
  const lists = q.income ? `${LISTS} AND (r.summary->'byKind'->>${add(q.income)})::bigint > 0` : LISTS;             // a list without this income is not read at all
  const p = cut(await rows<Entry>(pool, `SELECT i.run_id || '_' || i.id AS cursor, d.kind AS period, d.starts_on AS "from", d.ends_on AS "to", m.member_code AS code, m.full_name AS name, i.kind, i.reason, x.member_code AS "otherCode", x.full_name AS "otherName", i.amount_paise AS "amountPaise", r.approved_at AS "approvedAt"
    FROM (SELECT * FROM incomes WHERE run_id = ANY(ARRAY(${lists})) AND NOT is_void ${where} ORDER BY run_id, id LIMIT ${size + 1}) i JOIN members m ON m.id = i.member_id JOIN payout_runs r ON r.id = i.run_id JOIN periods d ON d.id = r.period_id
    LEFT JOIN members x ON i.kind = 'sponsor' AND x.id = (i.reason->>'memberId')::bigint ORDER BY i.run_id, i.id`, values), size);
  return { ...p, rows: p.rows.map(r => { const { kind, reason: _, otherCode: _c, otherName: _n, ...x } = r as Entry; return { ...x, income: NAMES[kind], reason: why(r as Entry) }; }) };
}
/** For everyone the saved totals of each list are used. Only the incomes of one member are added up here. */
async function incomeTotal(q: Query): Promise<Row> {
  const member = await incomeOf(q);
  if (member !== null) return (await one<Row>(pool, `SELECT coalesce(sum(amount_paise), 0)::bigint AS "amountPaise" FROM incomes WHERE member_id = $3 AND run_id = ANY(ARRAY(${LISTS})) AND NOT is_void AND ($4::text IS NULL OR kind = $4)`, [q.from, q.to, member, q.income ?? null]))!;
  return (await one<Row>(pool, `SELECT coalesce(sum(CASE WHEN $3::text IS NULL THEN (summary->>'earnedPaise')::bigint ELSE coalesce((summary->'byKind'->>$3)::bigint, 0) END), 0)::bigint AS "amountPaise" FROM payout_runs WHERE id IN (${LISTS})`, [q.from, q.to, q.income ?? null]))!;
}

// ----- The money of the company, for the dashboard -----

/** Sales and what the members got, for 12 months. This is not the profit, because the cost of the products is not known here. */
export const businessNumbers = () => remember('dashboard:business', 600, async () => {
  const today = await indiaToday(pool), first = (back: number) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
  const range = (from: string, to: string, by: 'day' | 'month') => sales({ from, to, by } as Query) as Promise<{ period: string; totalPaise: number; retailRefundPaise: number }[]>, sum = (l: { totalPaise: number; retailRefundPaise: number }[]) => l.reduce((t, r) => t + r.totalPaise - r.retailRefundPaise, 0);
  const month = first(0).slice(0, 7), given = (from: string) => rows<{ month: string; paise: number }>(pool, `SELECT to_char(approved_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, sum((summary->>'earnedPaise')::bigint - coalesce((summary->>'nanoFeePaise')::bigint, 0) - coalesce((summary->>'adminChargePaise')::bigint, 0))::bigint AS paise
    FROM payout_runs WHERE status IN ('approved', 'completed') AND NOT is_empty AND approved_at >= $1::date::timestamp AT TIME ZONE 'Asia/Kolkata' GROUP BY 1`, [from]);
  // A month that is over never changes: money that is given back later counts in the later month. So it is counted once a day.
  const [past, days, out] = await Promise.all([remember(`dashboard:months:${month}`, 86_400, () => range(first(11), new Date(Date.parse(`${first(0)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10), 'month')), range(first(1), today, 'day'), given(first(11))]);
  const ofDays = (m: string) => days.filter(d => d.period.startsWith(m));
  const months = Array.from({ length: 12 }, (_, i) => { const m = first(11 - i).slice(0, 7), salesPaise = sum(m === month ? ofDays(m) : past.filter(y => y.period === m)), payoutsPaise = out.find(g => g.month === m)?.paise ?? 0; return { month: m, salesPaise, payoutsPaise, leftPaise: salesPaise - payoutsPaise }; });
  // This month until today, compared with the same days of last month. Anything else would look like a loss on the first days of a month.
  const now = months.at(-1)!.salesPaise, before = sum(ofDays(first(1).slice(0, 7)).filter(d => d.period.slice(8) <= today.slice(8)));
  return { months, thisMonth: months.at(-1)!, growth: { salesPaise: now, sameDaysLastMonthPaise: before, percent: before > 0 ? Math.round((now - before) * 1000 / before) / 10 : null } };
});

// ----- Members -----

const MEMBERS = [...cols('text', { code: 'Member ID', name: 'Name', type: 'Type', status: 'Status', mobile: 'Mobile' }), ...cols('time', { joinedAt: 'Joined', greenAt: 'Green since' }), ...cols('text', { sponsorCode: 'Sponsor ID', sponsorName: 'Sponsor' }), ...cols('number', { level: 'Level', pairs: 'Pairs', leftTeam: 'Left team', rightTeam: 'Right team' })];
/** By joining date, or everyone below one member in team order. */
async function members(q: Query, after: string | undefined, size: number): Promise<Page> {
  const c = cursor(after, q.team ? 1 : 2), values: unknown[] = [q.from, q.to, q.type ?? null, q.status ?? null], add = (v: unknown) => `$${values.push(v)}`, FAR = `m.id, m.member_code, m.full_name, m.type, m.status, m.mobile, m.joined_at, m.green_at, m.sponsor_id, m.level_no, m.total_pairs, m.place_id`;
  let from: string;
  if (q.team) {
    const top = await one<{ pos: number; last: number }>(pool, 'SELECT o.pos, o.last_pos AS last FROM members m JOIN team_order o ON o.place_id = m.place_id WHERE m.member_code = $1', [asMemberCode(q.team)]);
    if (!top) throw notFound('This member');
    from = `SELECT ${FAR}, o.pos::text AS cursor, o.pos AS a, 0::bigint AS b FROM team_order o JOIN members m ON m.place_id = o.place_id WHERE o.pos > ${add(c ? Number(c[0]) : top.pos)} AND o.pos <= ${add(top.last)} AND o.pos > ${add(top.pos)} AND ${within('m.joined_at')}`;
  } else from = `SELECT ${FAR}, m.joined_at::text || '_' || m.id AS cursor, m.joined_at AS a, m.id AS b FROM members m WHERE ${within('m.joined_at')} ${c ? `AND (m.joined_at, m.id) > (${add(c[0])}::timestamptz, ${add(c[1])}::bigint)` : ''}`;
  return cut(await rows(pool, `SELECT x.cursor, x.member_code AS code, x.full_name AS name, x.type, x.status, ${q.mobile ? 'x.mobile, ' : ''}x.joined_at AS "joinedAt", x.green_at AS "greenAt", s.member_code AS "sponsorCode", s.full_name AS "sponsorName", x.level_no AS level, x.total_pairs AS pairs,
      coalesce(t.left_members, 0) AS "leftTeam", coalesce(t.right_members, 0) AS "rightTeam"
    FROM (${from} AND ($3::text IS NULL OR m.type = $3) AND ($4::text IS NULL OR m.status = $4) ORDER BY ${q.team ? 'o.pos' : 'm.joined_at, m.id'} LIMIT ${size + 1}) x
    LEFT JOIN members s ON s.id = x.sponsor_id LEFT JOIN team_counts t ON t.place_id = x.place_id ORDER BY x.a, x.b`, values), size);
}

// ----- Money that came in and went out -----

const TRANSACTIONS = [...cols('time', { at: 'Time' }), ...cols('text', { number: 'Order or payout', code: 'Member ID', name: 'Name', method: 'Method', reference: 'Reference' }), ...cols('money', { amountPaise: 'Amount' })];
const ORDER_OF = 'JOIN orders o ON o.id = x.order_id LEFT JOIN members m ON m.id = o.member_id LEFT JOIN customers c ON c.id = o.customer_id', WHO = 'm.member_code AS code, coalesce(m.full_name, c.full_name) AS name';
/** Refunds have two sources: payments that were sent back, and returned products. */
const MONEY: Record<Query['kind'], { table: string; at: string; amount: string; show: string; joins: string }[]> = {
  received: [{ table: 'payments', at: 'confirmed_at', amount: 'amount_paise', show: `o.order_no AS number, ${WHO}, x.method, x.provider_payment_id AS reference`, joins: ORDER_OF }],
  refunded: [{ table: 'payments', at: 'refunded_at', amount: 'amount_paise', show: `o.order_no AS number, ${WHO}, 'Payment returned' AS method, x.refund_reference AS reference`, joins: ORDER_OF }, { table: 'returns', at: 'refunded_at', amount: 'refund_paise', show: `o.order_no AS number, ${WHO}, 'Product returned' AS method, x.refund_reference AS reference`, joins: ORDER_OF }],
  paid_out: [{ table: 'payouts', at: 'paid_at', amount: 'net_paise', show: `'P' || x.id AS number, m.member_code AS code, m.full_name AS name, 'Bank' AS method, x.bank_reference AS reference`, joins: 'JOIN members m ON m.id = x.member_id' }],
};
async function transactions(q: Query, after: string | undefined, size: number): Promise<Page> {
  const c = cursor(after, 3), values: unknown[] = [q.from, q.to, ...(c ? [c[0], c[2]] : [])], from = Number(c?.[1]);
  const parts = MONEY[q.kind].map((m, i) => `(SELECT x.${m.at} AS at, ${i} AS source, x.id, x.${m.amount} AS "amountPaise", ${m.show} FROM (SELECT * FROM ${m.table} WHERE ${within(m.at)} ${!c ? '' : i === from ? `AND (${m.at}, id) > ($3::timestamptz, $4::bigint)` : `AND ${m.at} ${i < from ? '>' : '>='} $3::timestamptz AND $4::bigint IS NOT NULL`} ORDER BY ${m.at}, id LIMIT ${size + 1}) x ${m.joins})`);
  const list = await rows<Row & { cursor: string }>(pool, `SELECT *, at::text || '_' || source || '_' || id AS cursor FROM (${parts.join(' UNION ALL ')}) y ORDER BY y.at, y.source, y.id LIMIT ${size + 1}`, values);
  const p = cut(list, size); return { ...p, rows: p.rows.map(({ source: _, id: __, ...r }) => r) };
}

// ----- For the accountant -----

const GST = [...cols('text', { invoiceNo: 'Invoice' }), ...cols('time', { issuedAt: 'Date' }), ...cols('text', { orderNo: 'Order', name: 'Buyer', stateCode: 'State code', state: 'Place of supply', cancelled: 'Order cancelled', product: 'Product', hsnCode: 'HSN' }), ...cols('number', { quantity: 'Quantity', gst: 'GST %' }),
  ...cols('money', { taxablePaise: 'Before tax', cgstPaise: 'CGST', sgstPaise: 'SGST/UTGST', igstPaise: 'IGST', totalPaise: 'Total' })];
/** One line for every product in every invoice, with the same tax as on the printed invoice. A page is a number of invoices. */
async function gst(q: Query, after: string | undefined, size: number): Promise<Page> {
  const c = cursor(after, 2), list = await rows<{ cursor: string; orderId: number; deliveryPaise: number; same: boolean } & Row>(pool, `SELECT v.issued_at::text || '_' || v.id AS cursor, v.invoice_no AS "invoiceNo", v.issued_at AS "issuedAt", o.order_no AS "orderNo", o.ship_to->>'name' AS name, v.state_code AS "stateCode", s.name AS state,
      CASE WHEN o.status = 'cancelled' THEN 'yes' ELSE '' END AS cancelled, o.id AS "orderId", o.delivery_paise AS "deliveryPaise", v.seller->>'stateCode' = v.state_code AS same
    FROM (SELECT * FROM invoices WHERE ${within('issued_at')} ${c ? 'AND (issued_at, id) > ($3::timestamptz, $4::bigint)' : ''} ORDER BY issued_at, id LIMIT ${size + 1}) v JOIN orders o ON o.id = v.order_id JOIN states s ON s.code = v.state_code ORDER BY v.issued_at, v.id`, [q.from, q.to, ...(c ?? [])]);
  const shown = list.slice(0, size), items = Map.groupBy(await rows<Line & { orderId: number }>(pool, `SELECT order_id AS "orderId", product_name->>'en' AS name, hsn_code AS "hsnCode", quantity, price_paise AS "pricePaise", gst_bp AS "gstBp" FROM order_items WHERE order_id = ANY($1) ORDER BY id`, [shown.map(v => v.orderId)]), i => i.orderId);
  return { next: list.length > size ? shown.at(-1)!.cursor : null, rows: shown.flatMap(({ cursor: _, orderId, deliveryPaise, same, ...v }) => taxLines(items.get(orderId) ?? [], deliveryPaise, same).map(l => ({ ...v, product: l.name, hsnCode: l.hsnCode, quantity: l.quantity, gst: l.gstBp / 100, taxablePaise: l.taxablePaise, cgstPaise: l.cgstPaise, sgstPaise: l.sgstPaise, igstPaise: l.igstPaise, totalPaise: l.totalPaise }))) };
}

const TDS = [...cols('text', { code: 'Member ID', name: 'Name', pan: 'PAN' }), ...cols('day', { from: 'From', to: 'To' }), ...cols('time', { approvedAt: 'Approved' }), ...cols('money', { incomePaise: 'Income', tdsPaise: 'TDS', adminChargePaise: 'Admin charge', nanoFeePaise: 'Nano card', netPaise: 'To the bank' })];
const RUNS = `SELECT r.id FROM payout_runs r WHERE r.status IN ('approved', 'completed') AND ${within('r.approved_at')}`;
/** Tax counts on the day the list was approved. The full PAN is only in the download, because the accountant needs it for the tax office. */
async function tds(q: Query, after: string | undefined, size: number): Promise<Page> {
  const c = cursor(after, 2);
  const p = cut(await rows(pool, `SELECT p.run_id || '_' || p.id AS cursor, m.member_code AS code, m.full_name AS name, ${q.full ? 'm.pan_encrypted' : `'XXXXXX' || m.pan_last4`} AS pan, d.starts_on AS "from", d.ends_on AS "to", r.approved_at AS "approvedAt", p.earned_paise + p.held_before_paise AS "incomePaise", p.tds_paise AS "tdsPaise", p.admin_charge_paise AS "adminChargePaise", p.nano_fee_paise AS "nanoFeePaise", p.net_paise AS "netPaise"
    FROM (SELECT * FROM payouts WHERE run_id = ANY(ARRAY(${RUNS})) AND tds_paise > 0 ${c ? 'AND (run_id, id) > ($3::bigint, $4::bigint)' : ''} ORDER BY run_id, id LIMIT ${size + 1}) p JOIN members m ON m.id = p.member_id JOIN payout_runs r ON r.id = p.run_id JOIN periods d ON d.id = r.period_id ORDER BY p.run_id, p.id`, [q.from, q.to, ...(c ?? [])]), size);
  return q.full ? { ...p, rows: p.rows.map(r => ({ ...r, pan: decrypt(r.pan as Buffer) })) } : p;
}

// ----- All reports -----

const seen = { view: 'reports:view', download: 'reports:export' } as const, forAccountant = { view: 'invoices:view', download: 'invoices:export' } as const;
const whole = (list: (q: Query) => Promise<Row[]>, columns: Column[]) => ({ columns: () => columns, page: async (q: Query) => ({ rows: await list(q), next: null }), totals: async (q: Query) => addUp(await list(q), columns) });
const REPORTS: Record<string, Report> = {
  sales: { ...seen, days: 366, ...whole(sales, SALES) },
  income: { ...seen, days: 366, ...whole(income, INCOME) },
  'income-details': { ...seen, days: 100, columns: () => DETAILS, page: incomeDetails, totals: incomeTotal },
  members: { ...seen, columns: q => MEMBERS.filter(c => q.mobile || c.key !== 'mobile'), page: members },
  transactions: { ...seen, days: 100, columns: () => TRANSACTIONS, page: transactions, totals: async q => (await one<Row>(pool, `SELECT sum(n)::int AS count, coalesce(sum(paise), 0)::bigint AS "amountPaise" FROM (${MONEY[q.kind].map(m => `SELECT count(*) AS n, sum(${m.amount}) AS paise FROM ${m.table} WHERE ${within(m.at)}`).join(' UNION ALL ')}) x`, [q.from, q.to]))! },
  gst: { ...forAccountant, days: 100, batch: 1000, columns: () => GST, page: gst, totals: async q => (await slow(db => one<Row>(db, `SELECT count(*)::int AS count, coalesce(sum(taxable_paise), 0)::bigint AS "taxablePaise", coalesce(sum(cgst_paise), 0)::bigint AS "cgstPaise", coalesce(sum(sgst_paise), 0)::bigint AS "sgstPaise", coalesce(sum(igst_paise), 0)::bigint AS "igstPaise" FROM invoices WHERE ${within('issued_at')}`, [q.from, q.to])))! },
  tds: { ...forAccountant, days: 100, columns: () => TDS, page: tds, totals: async q => (await one<Row>(pool, `SELECT coalesce(sum((summary->>'tdsPaise')::bigint), 0)::bigint AS "tdsPaise" FROM payout_runs WHERE id IN (${RUNS})`, [q.from, q.to]))! },
};
const reportOf = (name: string | undefined): Report => { if (!name || !Object.hasOwn(REPORTS, name)) throw notFound('This report'); return REPORTS[name]!; };
export const reportStaff = ({ name }: { name?: string }): Permission => reportOf(name).view;
export const downloadPermission = (name: string): Permission => reportOf(name).download;

/** Without dates: this month until today. A team list without dates has everyone. */
async function ready(name: string, q: z.output<typeof reportQuery>, show: { full: boolean; mobile: boolean }): Promise<Query> {
  const r = reportOf(name), today = await indiaToday(pool), to = q.to ?? today, from = q.from ?? (q.team ? '2000-01-01' : `${to.slice(0, 7)}-01`);
  if (from > to) throw new ApiError(400, 'WRONG_DATES', 'The first day must be before the last day.');
  if (r.days && addDays(from, r.days) <= to) throw new ApiError(400, 'TOO_MANY_DAYS', `Choose ${r.days} days or less.`, { days: r.days });
  return { ...q, from, to, ...show };
}
/** The totals come with the first page only. */
export async function showReport(name: string, wanted: z.output<typeof reportQuery>, mobile: boolean) {
  const r = reportOf(name), q = await ready(name, wanted, { full: false, mobile });
  const [page, totals] = await Promise.all([r.page(q, q.after, PAGE), q.after === undefined && r.totals ? r.totals(q) : undefined]);
  return { from: q.from, to: q.to, columns: r.columns(q), ...page, ...(totals && { totals }) };
}
/** The file is sent while it is made, part by part. So a very long list needs little memory and holds no database connection between the parts. */
export async function reportFile(name: string, wanted: z.output<typeof reportQuery>, mobile: boolean, start: (q: Query) => Promise<void>) {
  const r = reportOf(name), q = await ready(name, wanted, { full: true, mobile }), columns = r.columns(q), size = r.batch ?? 5000, text = new TextEncoder();
  let part: Page | undefined = await r.page(q, undefined, size), head = headLine(columns);       // a problem is found before the download starts
  await start(q);
  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      if (!part) return out.close();
      try {
        const now = part;
        out.enqueue(text.encode(head + now.rows.map(x => dataLine(columns, x)).join(''))); head = '';
        part = now.next === null ? undefined : await r.page(q, now.next, size);
        if (!part) out.close();
      } catch (e) { console.error(`the download of the report ${name} stopped`, e); out.error(e); }
    },
  }, { highWaterMark: 1 });
  return { body, fileName: `${name}${name === 'transactions' ? `-${q.kind}` : ''}-${q.from}-to-${q.to}.csv` };
}
