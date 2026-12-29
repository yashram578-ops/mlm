import { one, pool, rows, transaction, transactionAgain, type Db } from './db.ts';
import { commission, countPairs, hasBoth, matchMonth, pairMoney } from './income-rules.ts';
import { FINISHED, makePayouts, savePayouts } from './payout-run.ts';
import { addDays, periodOf } from './periods.ts';
import { getPlan, levelAt, planOn, type Plan } from './plans.ts';

/**
 * The income calculation. Only the worker runs it; nothing here can be started from a browser.
 *
 * Weeks and months are handled one by one, in the order they end (a week before a month that ends on the same day).
 * The next one starts only after the last one is approved and its levels are saved. So every amount depends only on
 * approved results, and doing it again always gives the same answer.
 */
type Period = { id: number; kind: 'week' | 'month'; from: string; to: string };
const LONG = 'SET LOCAL statement_timeout = 600000', PART = 100_000, SAVE = 20_000;
const slow = <T extends object>(sql: string, values: unknown[]) => transaction(async db => { await db.query(LONG); return rows<T>(db, sql, values); });

/** Saves what was approved, then prepares the next week or month if it is over. Returns what was prepared. */
export async function prepareIncome(now = new Date()): Promise<{ runId: number; kind: string; from: string; to: string } | undefined> {
  await saveApproved();
  // Ten minutes after midnight, so a payment from the last second is surely saved.
  const today = new Date(now.getTime() - 10 * 60_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  await makePeriods(today);
  const next = await one<Period & { waits: boolean }>(pool, `SELECT p.id, p.kind, p.starts_on AS "from", p.ends_on AS "to", r.id IS NOT NULL AS waits
    FROM periods p LEFT JOIN payout_runs r ON r.period_id = p.id AND r.status <> 'rejected' WHERE p.ends_on < $1 AND r.applied_at IS NULL ORDER BY p.ends_on, p.kind DESC, p.id LIMIT 1`, [today]);
  if (!next || next.waits) return undefined;
  const planId = (await one<{ id: number | null }>(pool, `SELECT ${planOn('$1::date')} AS id`, [next.from]))?.id;
  if (!planId) return undefined;                                                 // nobody can join or buy without settings
  const plan = await getPlan(pool, planId);
  if (plan.levels.some(l => l.commissionBp === null || l.monthlyMinPaise === null)) throw new Error('Income cannot be calculated: a level has no commission or monthly minimum');
  // From here a late payment goes into the next week. This also waits for payments that are being saved now.
  await pool.query('UPDATE periods SET closed_at = coalesce(closed_at, now()) WHERE id = $1', [next.id]);
  const runId = await (next.kind === 'week' ? prepareWeek : prepareMonth)(next, plan);
  return { runId, kind: next.kind, from: next.from, to: next.to };
}

/** From the first joining or purchase, every week and month gets a record, also when nobody joined or bought in it. */
async function makePeriods(today: string): Promise<void> {
  const first = (await one<{ d: string }>(pool, `SELECT (happened_at AT TIME ZONE 'Asia/Kolkata')::date AS d FROM team_events ORDER BY id LIMIT 1`))?.d;
  if (!first) return;
  const all = await rows<Period>(pool, 'SELECT id, kind, starts_on AS "from", ends_on AS "to" FROM periods ORDER BY starts_on, id');
  const closesOn = (await one<{ d: number }>(pool, `SELECT week_closes_on AS d FROM plan_versions WHERE id = ${planOn('$1::date')}`, [today]))?.d;
  if (!closesOn) return;
  for (const kind of ['week', 'month'] as const) {
    const known = all.filter(p => p.kind === kind);
    for (let day = first; day <= today;) {
      let p: { from: string; to: string } | undefined = known.findLast(k => k.from <= day && day <= k.to);
      if (!p) { p = periodOf(kind, day, closesOn); await pool.query('INSERT INTO periods (kind, starts_on, ends_on) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [kind, p.from, p.to]); }
      day = addDays(p.to, 1);
    }
  }
}

// ----- Reading the tree -----

/** The whole tree in memory. A place always has a bigger number than the place above it, so one pass from the end counts every team. */
async function readTree(p: Period) {
  return transaction(async db => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'); await db.query(LONG);
    const max = (await one<{ n: number }>(db, 'SELECT coalesce(max(id), 0) AS n FROM tree_places'))!.n, size = max + 1, flags = () => new Uint8Array(size), sums = () => new Float64Array(size);
    const t = { max, parent: new Int32Array(size), side: flags(), member: sums(), isGreen: flags(), isTooLate: flags(), tailDone: flags(), isNano: flags(), hadBonus: flags(), pairs: sums(), earlier: [sums(), sums()] as const };
    // Green at the end of this week or month, not today: this may be calculated later.
    const green = p.kind === 'week' ? 'e.id IS NULL OR w.ends_on <= $3' : `(m.green_at AT TIME ZONE 'Asia/Kolkata')::date <= $3`, unit = p.kind === 'week' ? 'greens' : 'paise';
    for (let from = 0; from < max; from += PART) {
      const part = await db.query({ rowMode: 'array', values: [from, from + PART, p.to], text: `
        SELECT t.id, coalesce(t.parent_id, 0), t.side = 'R', coalesce(m.id, 0), coalesce(m.type = 'green' AND (${green}), false), m.tail_completed_at IS NOT NULL, m.nano_achieved_at IS NOT NULL,
               m.nano_bonus_at IS NOT NULL, coalesce(m.total_pairs, 0), coalesce(c.left_${unit}, 0), coalesce(c.right_${unit}, 0),
               coalesce(m.upgrade_deadline <= $3 AND NOT (m.type = 'green' AND (${green})), false)
        FROM tree_places t LEFT JOIN members m ON m.place_id = t.id LEFT JOIN member_carry c ON c.member_id = m.id
        ${p.kind === 'week' ? `LEFT JOIN team_events e ON e.member_id = m.id AND e.kind = 'green' LEFT JOIN periods w ON w.id = e.period_id` : ''}
        WHERE t.id > $1 AND t.id <= $2` });
      for (const r of part.rows as unknown as [number, number, boolean, number, boolean, boolean, boolean, boolean, number, number, number, boolean][]) {
        const id = r[0];
        t.parent[id] = r[1]; t.side[id] = r[2] ? 1 : 0; t.member[id] = r[3]; t.isGreen[id] = r[4] ? 1 : 0; t.tailDone[id] = r[5] ? 1 : 0; t.isNano[id] = r[6] ? 1 : 0;
        t.hadBonus[id] = r[7] ? 1 : 0; t.pairs[id] = r[8]; t.earlier[0][id] = r[9]; t.earlier[1][id] = r[10]; t.isTooLate[id] = r[11] ? 1 : 0;
      }
    }
    return t;
  });
}
type Tree = Awaited<ReturnType<typeof readTree>>;

/** For every place: the sum of its left team and of its right team. */
function addUp(t: Tree, own: ArrayLike<number>): readonly [Float64Array, Float64Array] {
  const both = [new Float64Array(t.max + 1), new Float64Array(t.max + 1)] as const;
  for (let id = t.max; id > 0; id--) { const up = t.parent[id]!; if (up) both[t.side[id]!]![up]! += own[id]! + both[0][id]! + both[1][id]!; }
  return both;
}
const at = (s: readonly [Float64Array, Float64Array], id: number) => ({ left: s[0][id]!, right: s[1][id]! });

// ----- The week: pairs and sponsor income -----

type Joined = { place: number; late: boolean };
async function prepareWeek(p: Period, plan: Plan): Promise<number> {
  const t = await readTree(p);
  const joined = await slow<Joined>(`SELECT e.place_id AS place, coalesce((m.green_at AT TIME ZONE 'Asia/Kolkata')::date > m.upgrade_deadline, false) AS late
    FROM team_events e JOIN members m ON m.id = e.member_id WHERE e.period_id = $1 AND e.kind = 'green' ORDER BY e.happened_at, e.id`, [p.id]);
  const own = new Float64Array(t.max + 1); for (const j of joined) own[j.place] = 1;
  const fresh = addUp(t, own), greens = addUp(t, t.isGreen), flushedBefore = pairsBeforeGreen(t, joined);
  const list: Row[] = [];
  for (let id = 1; id <= t.max; id++) {
    const earlier = at(t.earlier, id), now = at(fresh, id);
    // Orange and the time limit is over: all pairs up to now are flushed. The extra people of the bigger side stay.
    const flushed = t.isTooLate[id] ? Math.min(earlier.left + now.left, earlier.right + now.right) : flushedBefore.get(id) ?? 0;
    // Without a new person, only someone who became Green this week, or whose limit ended this week, has a change.
    const nano = t.isNano[id] === 1 || (t.isGreen[id] === 1 && hasBoth(at(greens, id), plan.nanoGreensEachSide)), becameGreen = own[id] && (earlier.left || earlier.right || nano);
    if (!now.left && !now.right && !flushed && !becameGreen) continue;
    const isGreen = t.isGreen[id] === 1, r = countPairs({ earlier, fresh: now, flushed, isGreen, tailDone: t.tailDone[id] === 1 });
    const total = t.pairs[id]! + r.pairs, money = pairMoney(r.pairs, plan.pairIncomePaise, plan.weeklyPairLimitPaise);
    list.push([t.member[id]!, earlier.left, earlier.right, now.left, now.right, flushed, r.pairs, r.left, r.right, money.earned, plan.weeklyPairLimitPaise, money.paid, total,
      levelAt(plan.levels, total).levelNo, r.tailDone, nano]);
  }
  return saveRun(p, plan, async (db, runId) => {
    await insertRows(db, 'weekly_results', 'member_id, left_brought, right_brought, left_new, right_new, flushed_pairs, pairs, left_carry, right_carry, earned_paise, limit_paise, paid_paise, total_pairs, level_no, tail_completed, nano_achieved',
      [...Array(13).fill('bigint'), 'smallint', 'boolean', 'boolean'], runId, list);
    await db.query(`INSERT INTO incomes (run_id, member_id, kind, income_key, amount_paise, reason) SELECT run_id, member_id, 'pair', 'pair:' || member_id || ':' || $2::bigint, paid_paise,
      jsonb_build_object('pairs', pairs, 'lostPaise', lost_paise, 'limitPaise', limit_paise) FROM weekly_results WHERE run_id = $1 AND paid_paise > 0 ORDER BY member_id`, [runId, p.id]);
    if (plan.sponsorIncomePaise > 0) await db.query(SPONSOR, [runId, p.id, plan.sponsorIncomePaise]);
  });
}

/** ₹500 for each person who became Green this week. The sponsor can be Orange or Green, and gets it at once. */
const SPONSOR = `
  INSERT INTO incomes (run_id, member_id, kind, income_key, amount_paise, reason)
  SELECT $1::bigint, s.id, 'sponsor', 'sponsor:' || x.id, $3, jsonb_build_object('memberId', x.id)
  FROM team_events e JOIN members x ON x.id = e.member_id JOIN members s ON s.id = x.sponsor_id
  WHERE e.period_id = $2 AND e.kind = 'green' AND s.type <> 'red' ORDER BY s.id, x.id`;

/** Members who became Green after their time limit: the pairs that were there before that moment are flushed. */
function pairsBeforeGreen(t: Tree, joined: Joined[]): Map<number, number> {
  const lost = new Map<number, number>();
  if (!joined.some(j => j.late)) return lost;
  // Each place gets a number in team order, so a team is one range of numbers.
  const size = addUp(t, new Float64Array(t.max + 1).fill(1)), pos = new Int32Array(t.max + 1);
  for (let id = 1; id <= t.max; id++) { const up = t.parent[id]!; pos[id] = up ? pos[up]! + 1 + (t.side[id] ? size[0][up]! : 0) : 1; }
  const order = Int32Array.from(joined, j => pos[j.place]!);
  joined.forEach((j, n) => {
    if (!j.late) return;
    const x = at(t.earlier, j.place), me = pos[j.place]!, middle = me + size[0][j.place]!, last = middle + size[1][j.place]!;
    for (let k = 0; k < n; k++) { const o = order[k]!; if (o > me && o <= last) { if (o <= middle) x.left++; else x.right++; } }
    lost.set(j.place, Math.min(x.left, x.right));
  });
  return lost;
}

// ----- The month: repurchase commission and bonuses -----

async function prepareMonth(p: Period, plan: Plan): Promise<number> {
  const t = await readTree(p), own = new Float64Array(t.max + 1);
  for (const e of await slow<{ place: number; paise: number }>('SELECT place_id AS place, sum(dp_paise)::bigint AS paise FROM team_events WHERE period_id = $1 GROUP BY place_id', [p.id])) own[e.place] = e.paise;
  // What each member bought, at MRP or DP, without delivery charges.
  const bought = new Map((await slow<{ id: number; paise: number }>(`SELECT member_id AS id, sum(items_paise)::bigint AS paise FROM orders WHERE kind = 'member' AND paid_at IS NOT NULL
    AND paid_at >= $1::date::timestamp AT TIME ZONE 'Asia/Kolkata' AND paid_at < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata' GROUP BY member_id`, [p.from, p.to])).map(b => [b.id, b.paise]));
  const fresh = addUp(t, own), nanos = addUp(t, t.isNano), list: Row[] = [], bonus: Row[] = [];
  for (let id = 1; id <= t.max; id++) {
    const earlier = at(t.earlier, id), now = at(fresh, id), member = t.member[id]!, isGreen = t.isGreen[id] === 1;
    if (now.left || now.right) {
      const m = matchMonth(earlier, now), level = levelAt(plan.levels, t.pairs[id]!), paid = bought.get(member) ?? 0, needed = isGreen ? level.monthlyMinPaise! : plan.orangeMonthlyMinPaise;
      const c = commission(m.matched, level.commissionBp!, paid, needed);
      list.push([member, earlier.left, earlier.right, now.left, now.right, m.matched, m.left, m.right, level.levelNo, level.commissionBp!, paid, needed, c.paid, c.missed]);
    }
    if (isGreen && !t.hadBonus[id] && plan.nanoBonusPaise > 0 && hasBoth(at(nanos, id), plan.nanoBonusEachSide))
      bonus.push([member, 'nano_bonus', `nano_bonus:${member}`, plan.nanoBonusPaise, JSON.stringify(at(nanos, id))]);
  }
  return saveRun(p, plan, async (db, runId) => {
    await insertRows(db, 'monthly_results', 'member_id, left_brought_paise, right_brought_paise, left_new_paise, right_new_paise, matched_paise, left_carry_paise, right_carry_paise, level_no, commission_bp, own_purchase_paise, minimum_paise, commission_paise, missed_paise',
      [...Array(8).fill('bigint'), 'smallint', 'int', ...Array(4).fill('bigint')], runId, list);
    await db.query(`INSERT INTO incomes (run_id, member_id, kind, income_key, amount_paise, reason) SELECT run_id, member_id, 'repurchase', 'repurchase:' || member_id || ':' || $2::bigint, commission_paise,
      jsonb_build_object('matchedPaise', matched_paise, 'commissionBp', commission_bp) FROM monthly_results WHERE run_id = $1 AND commission_paise > 0 ORDER BY member_id`, [runId, p.id]);
    await insertRows(db, 'incomes', 'member_id, kind, income_key, amount_paise, reason', ['bigint', 'text', 'text', 'bigint', 'jsonb'], runId, bonus);
    // Level bonus: once for each level that was reached in a week that ended in this month.
    await db.query(`INSERT INTO incomes (run_id, member_id, kind, income_key, amount_paise, reason)
      SELECT $1::bigint, w.member_id, 'level_bonus', 'level_bonus:' || w.member_id || ':' || l.min_pairs, l.level_bonus_paise, jsonb_build_object('levelNo', l.level_no, 'level', l.name)
      FROM plan_levels l JOIN weekly_results w ON w.total_pairs - w.pairs < l.min_pairs AND w.total_pairs >= l.min_pairs
      JOIN payout_runs r ON r.id = w.run_id AND r.applied_at IS NOT NULL JOIN periods p ON p.id = r.period_id AND p.kind = 'week' AND p.ends_on BETWEEN $3 AND $4
      WHERE l.plan_version_id = $2 AND l.level_bonus_paise > 0 ON CONFLICT (income_key) WHERE NOT is_void DO NOTHING`, [runId, plan.id, p.from, p.to]);
  });
}

// ----- Saving -----

type Row = (number | string | boolean)[];
/** Everything of one run is saved in one step. If it stops halfway, nothing is there and it can start again. */
async function saveRun(p: Period, plan: Plan, save: (db: Db, runId: number) => Promise<void>): Promise<number> {
  return transaction(async db => {
    await db.query(LONG);
    // If an earlier run of this period was rejected, its amounts do not count any more.
    await db.query('UPDATE incomes SET is_void = true WHERE NOT is_void AND run_id IN (SELECT id FROM payout_runs WHERE period_id = $1)', [p.id]);
    const { id } = (await one<{ id: number }>(db, 'INSERT INTO payout_runs (period_id, plan_version_id) VALUES ($1, $2) RETURNING id', [p.id, plan.id]))!;
    await save(db, id);
    await makePayouts(db, id, p.kind, plan);
    return id;
  });
}
async function insertRows(db: Db, table: string, columns: string, types: string[], runId: number, list: Row[]): Promise<void> {
  for (let i = 0; i < list.length; i += SAVE) {
    const part = list.slice(i, i + SAVE);
    await db.query(`INSERT INTO ${table} (run_id, ${columns}) SELECT $1::bigint, * FROM unnest(${types.map((t, k) => `$${k + 2}::${t}[]`).join(', ')})`, [runId, ...types.map((_, k) => part.map(r => r[k]))]);
  }
}

/**
 * After approval: levels, tail status, nano card and carry forward are saved for each member, a few thousand at a
 * time, so nobody who is paying has to wait. The final values are saved, so doing a part twice changes nothing.
 */
async function saveApproved(): Promise<void> {
  const run = await one<{ id: number; kind: 'week' | 'month'; endedAt: Date }>(pool, `SELECT r.id, p.kind, (p.ends_on + 1)::timestamp AT TIME ZONE 'Asia/Kolkata' - interval '1 second' AS "endedAt"
    FROM payout_runs r JOIN periods p ON p.id = r.period_id WHERE r.status IN ('approved', 'completed') AND r.applied_at IS NULL ORDER BY r.id LIMIT 1`);
  if (!run) return;
  const table = run.kind === 'week' ? 'weekly_results' : 'monthly_results', unit = run.kind === 'week' ? 'greens' : 'paise', column = run.kind === 'week' ? 'carry' : 'carry_paise';
  for (let from = 0; ;) {
    const to = (await one<{ to: number | null }>(pool, `SELECT max(member_id) AS "to" FROM (SELECT member_id FROM ${table} WHERE run_id = $1 AND member_id > $2 ORDER BY member_id LIMIT 5000) x`, [run.id, from]))!.to;
    if (to === null) break;
    await transactionAgain(async db => {
      if (run.kind === 'week') await db.query(`UPDATE members m SET total_pairs = r.total_pairs, level_no = r.level_no, tail_completed_at = CASE WHEN r.tail_completed THEN coalesce(m.tail_completed_at, $4) END, nano_achieved_at = CASE WHEN r.nano_achieved THEN coalesce(m.nano_achieved_at, $4) END
        FROM weekly_results r WHERE r.run_id = $1 AND r.member_id > $2 AND r.member_id <= $3 AND m.id = r.member_id
          AND (m.total_pairs, m.level_no, m.tail_completed_at IS NOT NULL, m.nano_achieved_at IS NOT NULL) IS DISTINCT FROM (r.total_pairs, r.level_no, r.tail_completed, r.nano_achieved)`, [run.id, from, to, run.endedAt]);
      await db.query(`INSERT INTO member_carry (member_id, left_${unit}, right_${unit}) SELECT member_id, left_${column}, right_${column} FROM ${table} WHERE run_id = $1 AND member_id > $2 AND member_id <= $3
        ON CONFLICT (member_id) DO UPDATE SET left_${unit} = excluded.left_${unit}, right_${unit} = excluded.right_${unit}`, [run.id, from, to]);
    });
    from = to;
  }
  if (run.kind === 'month') await pool.query(`UPDATE members m SET nano_bonus_at = $2 FROM incomes i WHERE i.run_id = $1 AND i.kind = 'nano_bonus' AND m.id = i.member_id AND m.nano_bonus_at IS NULL`, [run.id, run.endedAt]);
  await savePayouts(run.id);
  await transaction(async db => {
    await db.query(LONG);
    const r = await one<{ isEmpty: boolean }>(db, `UPDATE payout_runs SET applied_at = now(), status = CASE WHEN ${FINISHED} THEN 'completed' ELSE status END WHERE id = $1 RETURNING is_empty AS "isEmpty"`, [run.id]);
    // One job for all members of this run.
    if (run.kind === 'month') await db.query(`INSERT INTO jobs (kind, job_key, payload) VALUES ('missed_messages', $1, $2) ON CONFLICT (job_key) DO NOTHING`, [`missed:${run.id}`, JSON.stringify({ message: 'purchase_missed', runId: run.id })]);
    if (!r!.isEmpty) await db.query(`INSERT INTO jobs (kind, job_key, payload) VALUES ('payout_messages', $1, $2) ON CONFLICT (job_key) DO NOTHING`, [`payouts:${run.id}`, JSON.stringify({ message: 'payout_approved', runId: run.id })]);
  });
}
