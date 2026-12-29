import { z } from 'zod';
import { remember } from './cache.ts';
import { standing } from './checkout.ts';
import { one, pool, rows } from './db.ts';
import { countPairs, teamRating } from './income-rules.ts';
import { bonusWords, matchWords, pairWords, repurchaseWords, sponsorWords, waitingWords, type Month, type Week } from './income-words.ts';
import { getPlan, levelAt, planOn, type Plan } from './plans.ts';
import { PAGE } from './team.ts';

// A member sees an amount only after two admins have approved it. Until then the page says that it is being checked.
const APPROVED = `r.status IN ('approved', 'completed')`, TODAY = `(now() AT TIME ZONE 'Asia/Kolkata')::date`;
type Kind = 'sponsor' | 'pair' | 'repurchase' | 'nano_bonus' | 'level_bonus' | 'performance_bonus';

/** The settings of this month. Active settings never change, so they can stay in memory. */
async function planNow(): Promise<Plan | undefined> {
  const id = (await one<{ id: number | null }>(pool, `SELECT ${planOn(`date_trunc('month', ${TODAY})::date`)} AS id`))?.id;
  return id ? remember(`plan:${id}`, 3600, () => getPlan(pool, id)) : undefined;
}
/** Weeks and months that are over, but not approved yet. */
const beingChecked = () => rows<{ kind: string; from: string; to: string }>(pool, `SELECT p.kind, p.starts_on AS "from", p.ends_on AS "to" FROM periods p
  WHERE p.ends_on < ${TODAY} AND NOT EXISTS (SELECT 1 FROM payout_runs r WHERE r.period_id = p.id AND ${APPROVED}) ORDER BY p.ends_on LIMIT 6`);

// ----- Home -----

type Me = { type: 'red' | 'orange' | 'green'; mrpTotal: number; pairs: number; tailDone: boolean; isNano: boolean; feeTaken: boolean; cardSent: boolean; bonusPaid: boolean; greenBefore: string | null; daysLeft: number | null;
  leftGreens: number; rightGreens: number; leftPaise: number; rightPaise: number; countedAt: Date | null; earned: number; earnedLastMonth: number };

/** Everything for the first page and for the level page, in one call. */
export async function home(memberId: number, language: string) {
  const [m, plan, checking] = await Promise.all([
    one<Me>(pool, `SELECT m.type, m.mrp_total_paise AS "mrpTotal", m.total_pairs AS pairs, m.tail_completed_at IS NOT NULL AS "tailDone", m.nano_achieved_at IS NOT NULL AS "isNano", m.nano_fee_taken_at IS NOT NULL AS "feeTaken",
        m.nano_card_sent_at IS NOT NULL AS "cardSent", m.nano_bonus_at IS NOT NULL AS "bonusPaid", CASE WHEN m.type = 'orange' THEN m.upgrade_deadline END AS "greenBefore", CASE WHEN m.type = 'orange' THEN m.upgrade_deadline - ${TODAY} + 1 END AS "daysLeft",
        coalesce(c.left_greens, 0) AS "leftGreens", coalesce(c.right_greens, 0) AS "rightGreens", coalesce(c.left_month_paise, 0) AS "leftPaise", coalesce(c.right_month_paise, 0) AS "rightPaise", c.updated_at AS "countedAt", x.earned, x."earnedLastMonth"
      FROM members m LEFT JOIN team_counts c ON c.place_id = m.place_id CROSS JOIN LATERAL (
        SELECT coalesce(sum(i.amount_paise) FILTER (WHERE p.ends_on >= date_trunc('month', ${TODAY})), 0)::bigint AS earned, coalesce(sum(i.amount_paise) FILTER (WHERE p.ends_on < date_trunc('month', ${TODAY})), 0)::bigint AS "earnedLastMonth"
        FROM incomes i JOIN payout_runs r ON r.id = i.run_id AND ${APPROVED} JOIN periods p ON p.id = r.period_id AND p.ends_on >= date_trunc('month', ${TODAY}) - interval '1 month'
        WHERE i.member_id = m.id AND NOT i.is_void) x WHERE m.id = $1`, [memberId]), planNow(), beingChecked()]);
  const me = m!, month = { earnedPaise: me.earned, lastMonthPaise: me.earnedLastMonth, beingChecked: checking };
  if (!plan) return { type: me.type, month, requiredPurchase: null, neededForOrangePaise: null, neededForGreenPaise: null, waiting: null, team: null, level: null, tail: null, nano: null };
  const now = (await standing(pool, { id: memberId, type: me.type, mrpTotal: me.mrpTotal })).now, level = levelAt(plan.levels, me.pairs), next = plan.levels.find(l => l.minPairs > me.pairs);
  const team = { left: me.leftPaise, right: me.rightPaise };
  return {
    type: me.type, month, requiredPurchase: me.type === 'red' ? null : now.month, neededForOrangePaise: now.neededForOrangePaise, neededForGreenPaise: now.neededForGreenPaise,
    waiting: me.type === 'orange' && me.daysLeft! > 0 ? waiting(me, plan, language) : null,
    team: { leftPaise: team.left, rightPaise: team.right, rating: teamRating(team, plan.teamRatingRules), countedAt: me.countedAt },
    level: { levelNo: level.levelNo, name: level.name, commissionBp: level.commissionBp, pairs: me.pairs, fromPairs: level.minPairs, next: next ? { name: next.name, atPairs: next.minPairs, pairsLeft: next.minPairs - me.pairs } : null,
      all: plan.levels.map(({ levelNo, name, minPairs, commissionBp }) => ({ levelNo, name, minPairs, commissionBp })) },
    tail: me.tailDone ? 'completed' : 'pending',
    nano: { status: me.isNano ? 'completed' : 'pending', leftGreens: me.leftGreens, rightGreens: me.rightGreens, neededEachSide: plan.nanoGreensEachSide, feePaise: plan.nanoCardFeePaise, feeTaken: me.feeTaken, cardSent: me.cardSent,
      bonusPaise: plan.nanoBonusPaise, bonusPaid: me.bonusPaid },
  };
}

/** The pair income an Orange member gets by becoming Green in time. Sponsor income does not wait: it is paid every week. */
function waiting(me: Me, plan: Plan, language: string) {
  const { pairs } = countPairs({ earlier: { left: me.leftGreens, right: me.rightGreens }, fresh: { left: 0, right: 0 }, isGreen: true, tailDone: false });
  const amountPaise = Math.min(pairs * plan.pairIncomePaise, plan.weeklyPairLimitPaise);
  return amountPaise ? { amountPaise, pairs, before: me.greenBefore, daysLeft: me.daysLeft, words: waitingWords(language, amountPaise, me.daysLeft!) } : null;
}

// ----- My earnings -----

export const earningsQuery = z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Write the month like 2027-01.').optional(), kind: z.enum(['sponsor', 'pair', 'repurchase', 'bonus']).optional(), before: z.coerce.number().int().positive().optional() })
  .refine(q => !(q.month && q.kind) && !(q.before && !q.kind), 'Choose a month, or one kind of income.');

/** One month: a week belongs to the month in which it ends. */
export async function monthEarnings(memberId: number, month?: string) {
  const [list, checking] = await Promise.all([rows<{ period: 'week' | 'month'; from: string; to: string; kind: Kind; count: number; paise: number }>(pool, `
    WITH m AS (SELECT coalesce($2 || '-01', to_char(${TODAY}, 'YYYY-MM-01'))::date AS d)
    SELECT p.kind AS period, p.starts_on AS "from", p.ends_on AS "to", i.kind, count(*)::int AS count, sum(i.amount_paise)::bigint AS paise
    FROM m JOIN periods p ON p.ends_on >= m.d AND p.ends_on < m.d + interval '1 month' JOIN payout_runs r ON r.period_id = p.id AND ${APPROVED} JOIN incomes i ON i.run_id = r.id AND i.member_id = $1 AND NOT i.is_void
    GROUP BY p.id, i.kind ORDER BY p.ends_on DESC, p.kind, i.kind`, [memberId, month ?? null]), beingChecked()]);
  const total = (kinds: Kind[]) => list.filter(x => kinds.includes(x.kind)).reduce((s, x) => s + x.paise, 0), shown = month ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
  const all = { sponsorPaise: total(['sponsor']), pairPaise: total(['pair']), repurchasePaise: total(['repurchase']), bonusPaise: total(['nano_bonus', 'level_bonus', 'performance_bonus']) };
  return { month: shown, totalPaise: list.reduce((s, x) => s + x.paise, 0), ...all, list: list.map(({ paise, ...x }) => ({ ...x, amountPaise: paise })), beingChecked: checking.filter(c => c.to.startsWith(shown)) };
}

// Every number of one week and of one month, with the names used on the pages.
const WEEK = `w.run_id AS key, p.starts_on AS "from", p.ends_on AS "to", w.left_brought AS "leftBefore", w.right_brought AS "rightBefore", w.left_new AS "leftNew", w.right_new AS "rightNew",
  w.flushed_pairs AS "flushedPairs", w.pairs, w.left_carry AS "leftSaved", w.right_carry AS "rightSaved", w.earned_paise AS "earnedPaise", w.limit_paise AS "limitPaise", w.paid_paise AS "paidPaise", w.lost_paise AS "lostPaise",
  w.tail_completed AS "tailCompleted", coalesce((m.green_at AT TIME ZONE 'Asia/Kolkata')::date <= p.ends_on, false) AS "wasGreen", coalesce(m.upgrade_deadline <= p.ends_on, false) AS "limitOver"`;
const MONTH = `w.run_id AS key, p.starts_on AS "from", p.ends_on AS "to", w.left_brought_paise AS "leftBeforePaise", w.right_brought_paise AS "rightBeforePaise", w.left_new_paise AS "leftNewPaise", w.right_new_paise AS "rightNewPaise",
  w.matched_paise AS "matchedPaise", w.left_carry_paise AS "leftSavedPaise", w.right_carry_paise AS "rightSavedPaise", w.level_no AS "levelNo", w.commission_bp AS "commissionBp", w.own_purchase_paise AS "boughtPaise", w.minimum_paise AS "neededPaise",
  w.commission_paise AS "paidPaise", w.missed_paise AS "missedPaise"`;
type Side = { leftBefore: number; rightBefore: number; leftNew: number; rightNew: number };
type SideMoney = { leftBeforePaise: number; rightBeforePaise: number; leftNewPaise: number; rightNewPaise: number };

/** Every income of one payout with its reason, for the receipt. Pair and repurchase income also show both sides of the match. */
export async function payoutLines(memberId: number, payoutId: number, language: string): Promise<{ kind: Kind; words: string; paise: number }[]> {
  const list = await rows<{ kind: Kind; paise: number; runId: number; reason: { left?: number; right?: number; level?: string }; name: string | null; code: string | null; greenAt: Date | null }>(pool, `
    SELECT i.kind, i.amount_paise AS paise, i.run_id AS "runId", i.reason, x.full_name AS name, x.member_code AS code, x.green_at AS "greenAt" FROM payouts o JOIN incomes i ON i.run_id = o.run_id AND i.member_id = o.member_id AND NOT i.is_void
      LEFT JOIN members x ON i.kind = 'sponsor' AND x.id = (i.reason->>'memberId')::bigint WHERE o.id = $1 AND o.member_id = $2 ORDER BY i.id`, [payoutId, memberId]);
  const from = (table: string) => `FROM ${table} w JOIN payout_runs r ON r.id = w.run_id JOIN periods p ON p.id = r.period_id JOIN members m ON m.id = w.member_id WHERE w.run_id = $1 AND w.member_id = $2`;
  return Promise.all(list.map(async i => {
    let words: string;
    if (i.kind === 'pair') { const w = (await one<Week & Side>(pool, `SELECT ${WEEK} ${from('weekly_results')}`, [i.runId, memberId]))!; words = `${matchWords(language, w.leftBefore + w.leftNew, w.rightBefore + w.rightNew)} ${pairWords(language, w)}`; }
    else if (i.kind === 'repurchase') { const w = (await one<Month & SideMoney>(pool, `SELECT ${MONTH} ${from('monthly_results')}`, [i.runId, memberId]))!; words = `${matchWords(language, w.leftBeforePaise + w.leftNewPaise, w.rightBeforePaise + w.rightNewPaise, true)} ${repurchaseWords(language, w)}`; }
    else words = i.kind === 'sponsor' ? `${sponsorWords(language, i.paise, i.name!, i.greenAt!)} (${i.code})` : bonusWords(language, i.paise, i.reason);
    return { kind: i.kind, words, paise: i.paise };
  }));
}

/** One kind of income, newest first, each with its reason. Weeks and months without money are shown too, because people ask about them. */
export async function earningsOf(memberId: number, kind: 'sponsor' | 'pair' | 'repurchase' | 'bonus', before: number | undefined, language: string) {
  const values = [memberId, before ?? null];
  const page = <T extends { key: number }, R>(list: T[], show: (x: Omit<T, 'key'>) => R) => ({ kind, list: list.slice(0, PAGE).map(({ key: _, ...x }) => show(x)), next: list.length > PAGE ? list[PAGE - 1]!.key : null });
  const run = (table: string) => `FROM ${table} w JOIN payout_runs r ON r.id = w.run_id AND ${APPROVED} JOIN periods p ON p.id = r.period_id`, mine = `WHERE w.member_id = $1 AND ($2::bigint IS NULL OR w.run_id < $2) ORDER BY w.run_id DESC LIMIT ${PAGE + 1}`;
  if (kind === 'pair') return page(await rows<Week & { key: number; from: string; to: string }>(pool, `SELECT ${WEEK} ${run('weekly_results')} JOIN members m ON m.id = w.member_id ${mine}`, values), w => ({ ...w, words: pairWords(language, w) }));
  if (kind === 'repurchase') return page(await rows<Month & { key: number; to: string }>(pool, `SELECT ${MONTH} ${run('monthly_results')} ${mine}`, values), w => ({ ...w, words: repurchaseWords(language, w) }));
  const list = await rows<{ key: number; from: string; to: string; kind: Kind; amountPaise: number; reason: { left?: number; right?: number; level?: string }; code: string | null; name: string | null; greenAt: Date | null }>(pool, `
    SELECT i.id AS key, p.starts_on AS "from", p.ends_on AS "to", i.kind, i.amount_paise AS "amountPaise", i.reason, x.member_code AS code, x.full_name AS name, x.green_at AS "greenAt"
    FROM incomes i JOIN payout_runs r ON r.id = i.run_id AND ${APPROVED} JOIN periods p ON p.id = r.period_id LEFT JOIN members x ON i.kind = 'sponsor' AND x.id = (i.reason->>'memberId')::bigint
    WHERE i.member_id = $1 AND ($2::bigint IS NULL OR i.id < $2) AND i.kind = ANY($3) AND NOT i.is_void ORDER BY i.id DESC LIMIT ${PAGE + 1}`, [...values, kind === 'sponsor' ? ['sponsor'] : ['nano_bonus', 'level_bonus', 'performance_bonus']]);
  return page(list, ({ code, name, greenAt, reason, ...x }) => kind === 'sponsor' ? { ...x, person: { code, name }, words: sponsorWords(language, x.amountPaise, name!, greenAt!) } : { ...x, words: bonusWords(language, x.amountPaise, reason) });
}
