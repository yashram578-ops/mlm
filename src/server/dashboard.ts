import { remember } from './cache.ts';
import { one, pool, rows } from './db.ts';
import { joiningRules } from './members.ts';
import type { Permission } from './permissions.ts';
import { businessNumbers } from './reports.ts';
import { can, type Actor } from './session.ts';

type Count = Record<string, number>;
const START = (part: 'day' | 'month') => `date_trunc('${part}', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;
/** Counted at most once in a minute, however many admins look at it. */
const load = () => remember('dashboard', 60, async () => {
  const [rules, people, fresh, sales, lists, pending] = await Promise.all([joiningRules(pool),
    rows<{ type: string; status: string; n: number }>(pool, 'SELECT type, status, count(*)::int AS n FROM members GROUP BY type, status'),
    one<Count>(pool, `SELECT count(*) FILTER (WHERE joined_at >= ${START('day')})::int AS "joinedToday", count(*)::int AS "joinedThisMonth" FROM members WHERE joined_at >= ${START('month')}`),
    rows<{ kind: string } & Count>(pool, `SELECT kind, count(*) FILTER (WHERE paid_at >= ${START('day')})::int AS "ordersToday", coalesce(sum(total_paise) FILTER (WHERE paid_at >= ${START('day')}), 0)::bigint AS "todayPaise", count(*)::int AS "ordersThisMonth", sum(total_paise)::bigint AS "thisMonthPaise"
      FROM orders WHERE paid_at >= ${START('month')} GROUP BY kind`),
    rows<{ kind: string }>(pool, `SELECT DISTINCT ON (p.kind) p.kind, r.id, p.starts_on AS "from", p.ends_on AS "to", r.status, r.is_empty AS "isEmpty", r.summary FROM payout_runs r JOIN periods p ON p.id = r.period_id WHERE r.status NOT IN ('preparing', 'rejected') ORDER BY p.kind, p.ends_on DESC, r.id DESC`),
    one<Count>(pool, `SELECT (SELECT count(*)::int FROM kyc_requests WHERE status = 'pending') AS kyc, (SELECT count(*)::int FROM payout_runs WHERE status = 'prepared') AS "payoutsToCheck", (SELECT count(*)::int FROM payout_runs WHERE status = 'checked') AS "payoutsToApprove",
      (SELECT count(*)::int FROM returns WHERE status = 'recorded') AS returns, (SELECT count(*)::int FROM returns WHERE status = 'approved') AS "returnRefunds", (SELECT count(*)::int FROM payments WHERE status = 'refund_due') AS "paymentRefunds",
      (SELECT count(*)::int FROM tickets WHERE status = 'open') AS tickets, (SELECT count(*)::int FROM orders WHERE status = 'pending' AND pay_until IS NOT NULL AND kind = 'retail') AS "retailBankPayments", (SELECT count(*)::int FROM orders WHERE status = 'pending' AND pay_until IS NOT NULL AND kind = 'member') AS "memberBankPayments", (SELECT count(*)::int FROM orders WHERE kind = 'retail' AND status IN ('confirmed', 'processing')) AS "retailOrdersToSend", (SELECT count(*)::int FROM orders WHERE kind = 'member' AND status IN ('confirmed', 'processing')) AS "memberOrdersToSend",
      (SELECT count(*)::int FROM members WHERE nano_fee_taken_at IS NOT NULL AND nano_card_sent_at IS NULL) AS "nanoCards", (SELECT count(*)::int FROM product_reviews WHERE NOT is_approved) AS reviews, (SELECT count(*)::int FROM products WHERE is_published AND stock - reserved <= low_stock_at) AS "lowStock"`),
  ]);
  const count = (type: string) => people.reduce((t, p) => t + (p.type === type && p.status !== 'blocked' ? p.n : 0), 0);
  const members = { green: count('green'), orange: count('orange'), red: count('red'), blocked: people.reduce((t, p) => t + (p.status === 'blocked' ? p.n : 0), 0), total: people.reduce((t, p) => t + p.n, 0), ...fresh, greenFromPaise: rules?.greenPaise ?? null };
  const none = { ordersToday: 0, todayPaise: 0, ordersThisMonth: 0, thisMonthPaise: 0 }, of = (kind: string) => { const { kind: _, ...s } = sales.find(x => x.kind === kind) ?? { kind, ...none }; return s; };
  return { at: new Date(), members, retailSales: of('retail'), memberSales: of('member'), latestPayouts: lists, pending: pending! };
});

const PENDING: Record<string, Permission> = { kyc: 'kyc:view', payoutsToCheck: 'payouts:view', payoutsToApprove: 'payouts:view', returns: 'returns:view', returnRefunds: 'returns:view', paymentRefunds: 'returns:view', tickets: 'support:view', retailBankPayments: 'retail_orders:view', memberBankPayments: 'member_orders:view', retailOrdersToSend: 'retail_orders:view', memberOrdersToSend: 'member_orders:view', nanoCards: 'members:view', reviews: 'cms:view', lowStock: 'products:view' };
/** Every admin sees only the parts that they may also open. */
export async function dashboardFor(actor: Actor) {
  const [d, business] = await Promise.all([load(), can(actor, 'reports:view') ? businessNumbers() : undefined]), sees = (p: Permission) => can(actor, p) || can(actor, 'reports:view');
  return { at: d.at, ...(sees('members:view') && { members: d.members }), ...(sees('retail_orders:view') && { retailSales: d.retailSales }), ...(sees('member_orders:view') && { memberSales: d.memberSales }), ...(sees('payouts:view') && { latestPayouts: d.latestPayouts }), ...(business && { business }),
    pending: Object.fromEntries(Object.entries(d.pending).filter(([k]) => can(actor, PENDING[k]!))) };
}
