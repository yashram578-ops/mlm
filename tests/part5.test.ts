import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { countTeams } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { commission, countPairs, hasBoth, matchMonth, pairMoney, percentOf, teamRating } from '../src/server/income-rules.ts';
import { pairWords, repurchaseWords, sponsorWords } from '../src/server/income-words.ts';
import { prepareIncome } from '../src/server/income.ts';
import { addDays, periodOf } from '../src/server/periods.ts';
import { levelAt } from '../src/server/plans.ts';
import { Browser, db, ok, refused } from './client.ts';

const RS = 100, q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
const S = (left: number, right: number) => ({ left, right });

// ----- 1. The examples of docs/income-rules.md, as plain sums -----

test('rules: pairs, carry forward and tail status', () => {
  const week = (earlier: any, fresh: any, more = {}) => countPairs({ earlier, fresh, isGreen: true, tailDone: false, ...more });
  // Example A
  assert.deepEqual(week(S(0, 0), S(3, 1)), { pairs: 1, left: 2, right: 0, tailDone: true }); assert.deepEqual(week(S(2, 0), S(0, 2), { tailDone: true }), { pairs: 2, left: 0, right: 0, tailDone: true });
  // Tail status: the first pair waits for one more Green
  assert.deepEqual(week(S(0, 0), S(1, 1)), { pairs: 0, left: 1, right: 1, tailDone: false }); assert.deepEqual(week(S(1, 1), S(1, 0)), { pairs: 1, left: 1, right: 0, tailDone: true });
  assert.deepEqual(week(S(0, 0), S(5, 0)), { pairs: 0, left: 5, right: 0, tailDone: false }); assert.deepEqual(week(S(0, 0), S(1, 1), { tailDone: true }), { pairs: 1, left: 0, right: 0, tailDone: true });
  // Orange: remembered, not paid. In time: paid. Too late: the pairs are flushed, the extra people of the bigger side stay
  assert.deepEqual(week(S(0, 0), S(2, 2), { isGreen: false }), { pairs: 0, left: 2, right: 2, tailDone: false }); assert.equal(week(S(2, 2), S(0, 0)).pairs, 2); assert.deepEqual(week(S(2, 2), S(0, 0), { flushed: 2 }), { pairs: 0, left: 0, right: 0, tailDone: false });
  assert.deepEqual(week(S(5, 3), S(0, 0), { flushed: 3, isGreen: false }), { pairs: 0, left: 2, right: 0, tailDone: false }); assert.deepEqual(week(S(2, 0), S(0, 1)), { pairs: 1, left: 1, right: 0, tailDone: true });
});
test('rules: weekly limit, repurchase, monthly minimum, levels, nano card and rating', () => {
  // Example B: 510 and 500
  const b = countPairs({ earlier: S(0, 0), fresh: S(510, 500), isGreen: true, tailDone: false }); assert.deepEqual([b.pairs, b.left, b.right], [500, 10, 0]);
  assert.deepEqual(pairMoney(500, 1000 * RS, 130000 * RS), { earned: 500000 * RS, paid: 130000 * RS, lost: 370000 * RS }); assert.deepEqual(pairMoney(130, 1000 * RS, 130000 * RS), { earned: 130000 * RS, paid: 130000 * RS, lost: 0 });
  // The two months at 10%
  const one = matchMonth(S(0, 0), S(5000 * RS, 12000 * RS)); assert.deepEqual(one, { matched: 5000 * RS, left: 0, right: 7000 * RS }); assert.deepEqual(commission(one.matched, 1000, 2000, 2000), { paid: 500 * RS, missed: 0 });
  const two = matchMonth(S(one.left, one.right), S(9000 * RS, 1000 * RS)); assert.deepEqual(two, { matched: 8000 * RS, left: 1000 * RS, right: 0 }); assert.deepEqual(commission(two.matched, 1000, 1999, 2000), { paid: 0, missed: 800 * RS });
  assert.equal(percentOf(50000 * RS, 1000), 5000 * RS); assert.equal(percentOf(1000000 * RS, 500), 50000 * RS); assert.equal(percentOf(99, 950), 9); assert.equal(percentOf(9_007_199_254_740_991, 1000), 900_719_925_474_099);
  const levels = [0, 100, 250, 500, 1000, 2500, 5000, 10000, 20000, 40000, 50000].map((minPairs, i) => ({ levelNo: i + 1, minPairs })) as any[];
  assert.deepEqual([0, 99, 100, 249, 250, 499, 500, 999, 1000, 2499, 2500, 4999, 5000, 9999, 10000, 19999, 20000, 39999, 40000, 49999, 50000, 9e6].map(p => levelAt(levels, p).levelNo), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11]);
  assert.equal(hasBoth(S(10, 10), 10), true); assert.equal(hasBoth(S(30, 9), 10), false);
  const r = { goodFromPaise: 100, excellentFromPaise: 200 }; assert.deepEqual([S(99, 900), S(100, 900), S(200, 200)].map(m => teamRating(m, r)), ['poor', 'good', 'excellent']); assert.equal(teamRating(S(1, 1), null), null);
});
test('the reason in simple words, in three languages', () => {
  const w = { pairs: 3, earnedPaise: 3000 * RS, limitPaise: 130000 * RS, paidPaise: 3000 * RS, lostPaise: 0, flushedPairs: 0, leftSaved: 2, rightSaved: 0, tailCompleted: true, wasGreen: true, limitOver: false };
  assert.equal(pairWords('en', w), '₹3,000 for 3 pairs. 2 people on your left are saved for next week.'); assert.match(pairWords('hi', w), /3 जोड़ी के लिए ₹3,000/); assert.match(pairWords('gu', w), /3 જોડી માટે ₹3,000/);
  assert.equal(pairWords('en', { ...w, pairs: 500, earnedPaise: 500000 * RS, paidPaise: 130000 * RS, lostPaise: 370000 * RS, leftSaved: 0 }), 'You earned ₹5,00,000. The weekly limit is ₹1,30,000, so ₹3,70,000 is not paid.');
  assert.match(pairWords('en', { ...w, pairs: 0, leftSaved: 1, rightSaved: 1, tailCompleted: false }), /first pair is ready/); assert.match(pairWords('en', { ...w, pairs: 0, leftSaved: 1, rightSaved: 1, tailCompleted: false, wasGreen: false }), /Become Green in time/);
  const lost = { ...w, pairs: 0, earnedPaise: 0, paidPaise: 0, flushedPairs: 3, tailCompleted: false, wasGreen: false, limitOver: true }; assert.equal(pairWords('en', lost), '3 pairs were lost, because you were not Green by your last day. Your last day is over. New pairs are lost every week until you become Green.'); assert.match(pairWords('hi', lost), /3 जोड़ी/); assert.match(pairWords('gu', lost), /3 જોડી/);
  const m = { from: '2027-01-01', matchedPaise: 8000 * RS, commissionBp: 950, paidPaise: 0, missedPaise: 760 * RS, leftSavedPaise: 0, rightSavedPaise: 0 };
  assert.equal(repurchaseWords('en', m), '₹760 was not paid, because the January purchase was not made.'); assert.match(repurchaseWords('hi', m), /जनवरी/); assert.match(repurchaseWords('gu', m), /જાન્યુઆરી/); assert.equal(repurchaseWords('en', { ...m, paidPaise: 760 * RS, missedPaise: 0, rightSavedPaise: 1250 }), '₹760, which is 9.5% of ₹8,000. ₹12.50 on your right is saved for next month.');
  assert.equal(sponsorWords('en', 500 * RS, 'Suresh', new Date('2027-01-10T06:00:00Z')), '₹500, because Suresh became Green on 10 January.');
});

// ----- 2. The real calculation, on people who join in the coming months -----

type P = { id: number; place: number; loginId: number };
let start = '', monday = '', old = '', spine: P, admins: number[] = [], n = 0, mobile = 8000000000;
const D = (days: number) => addDays(start, days), W = (week: number, day = 0) => addDays(monday, week * 7 + day), noon = (day: string) => `${day}T12:00:00+05:30`;
const known = new Map<string, number>();
async function period(kind: 'week' | 'month', day: string): Promise<number> {
  const { from, to } = periodOf(kind, day, 7), key = kind + from; if (known.has(key)) return known.get(key)!;
  await q('insert into periods (kind, starts_on, ends_on) values ($1, $2, $3) on conflict do nothing', [kind, from, to]); const [p] = await q('select id from periods where kind = $1 and starts_on = $2', [kind, from]); known.set(key, p.id); return p.id;
}
/** Someone below another person. "green" and "orange" are days. People who are Green later are Orange or not yet counted before. */
async function person(up: P, side: 'L' | 'R', o: { green?: string; orange?: string; sponsor?: P; hour?: string } = {}): Promise<P> {
  const no = 8000000 + ++n, { green, orange } = o, at = green && (o.hour ? `${green}T${o.hour}:00+05:30` : noon(green));
  const [m] = await q(`with l as (insert into logins (kind, login_name, password_hash) values ('member', 'alm' || $1, 'x') returning id), p as (insert into tree_places (parent_id, side) values ($2, $3) returning id) select l.id login, p.id place from l, p`, [String(no), up.place, side]);
  const [x] = await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, joined_at, orange_at, upgrade_deadline, green_at)
    values ('ALM' || $1, $2, $3, $4, 'Person ' || $1, '1990-01-01', $5, $6, 'x', '123K', '2099-01-01', $7, 'active', now(), $8, $9, $10) returning id`, [String(no), m.login, (o.sponsor ?? up).id, m.place, String(++mobile), `T${no}`, green ? 'green' : 'orange', orange || !green ? noon(orange ?? start) : null, orange || !green ? addDays(orange ?? start, 29) : null, at ?? null]);
  if (green) await q(`insert into team_events (event_key, kind, place_id, member_id, period_id, period_kind, happened_at) values ('green:' || $1::bigint, 'green', $2, $1, $3, 'week', $4)`, [x.id, m.place, await period('week', green), at]);
  return { id: x.id, place: m.place, loginId: m.login };
}
/** Many Greens in one line below someone, on one side. */
async function line(up: P, side: 'L' | 'R', count: number, green: string, sponsor?: P) { let last = up; for (let i = 0; i < count; i++) last = await person(last, i ? 'L' : side, { green, sponsor: sponsor ?? up }); return last; }
/** A new person at the top of their own small tree, so the examples do not touch each other. */
/** "old" is a day before the examples start. */
async function root(o: Parameters<typeof person>[2] = { green: old }): Promise<P> { const r = await person(spine, 'L', o); spine = await person(spine, 'R', { green: old }); return r; }
async function buy(who: P, day: string, amount: number, dp = amount) {
  const [o] = await q(`insert into orders (order_no, kind, member_id, purpose, price_type, status, items_paise, dp_value_paise, ship_to, paid_at, created_at) values ($1, 'member', $2, 'repurchase', 'DP', 'confirmed', $3, $4, '{}', $5, $5) returning id`, [`T-${randomUUID()}`, who.id, amount, dp, noon(day)]);
  await q(`insert into team_events (event_key, kind, place_id, member_id, order_id, dp_paise, period_id, period_kind, happened_at) values ('repurchase:' || $1::bigint, 'repurchase', $2, $3, $1, $4, $5, 'month', $6)`, [o.id, who.place, who.id, dp, await period('month', day), noon(day)]);
}
const midnight = (day: string, minutes = 11) => new Date(Date.parse(`${day}T00:00:00+05:30`) + minutes * 60_000);
const approve = (runId: number) => q(`update payout_runs set status = 'approved', checked_by = $2, checked_at = now(), approved_by = $3, approved_at = now() where id = $1 and status = 'prepared'`, [runId, ...admins]);
/** Prepares and approves everything that is over on this day. */
async function until(day: string) { const done = []; for (let r = await prepareIncome(midnight(day)); r; r = await prepareIncome(midnight(day))) { await approve(r.runId); done.push(r); } return done; }
const week = async (p: P, day: string) => (await q(`select w.* from weekly_results w join payout_runs r on r.id = w.run_id and r.status in ('approved', 'completed') where w.member_id = $1 and r.period_id = $2`, [p.id, await period('week', day)]))[0];
const month = async (p: P, day: string) => (await q(`select w.* from monthly_results w join payout_runs r on r.id = w.run_id and r.status in ('approved', 'completed') where w.member_id = $1 and r.period_id = $2`, [p.id, await period('month', day)]))[0];
const money = async (p: P, kind: string) => (await q('select i.amount_paise a, i.reason from incomes i where member_id = $1 and kind = $2 and not is_void order by id', [p.id, kind])).map(i => i.a / RS);
const member = async (p: P) => (await q('select * from members where id = $1', [p.id]))[0];
async function inside(p: { loginId: number }): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [p.loginId, token]); b.cookies.set('almighty_session', token); return b; }

before(async () => {
  // The examples start on the first day of a month, at least two months from now.
  const today = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d; start = addDays(periodOf('month', addDays(today, 62), 7).to, 1); monday = addDays(periodOf('week', start, 7).to, 1); old = D(-2);
  // The amounts of the rules sheet, for today and for the examples. Other tests may have saved other amounts for the days between.
  for (const day of ['2020-01-02', D(-20)]) {
    const [plan] = await q(`insert into plan_versions (effective_from, green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, week_closes_on, red_valid_days, orange_upgrade_days, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, max_accounts_per_pan, max_accounts_per_mobile, tds_bp, team_rating_rules)
      values ($1, 899000, 200000, 50000, 100000, 13000000, 7, 15, 30, 100000, 10, 50000, 10, 1000000, 7, 7, 200, '{"goodFromPaise": 100000, "excellentFromPaise": 500000}') returning id`, [day]);
    await q(`insert into plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise, level_bonus_paise) select $1, level_no, name, min_pairs, coalesce(commission_bp, 300), 200000, case level_no when 2 then 100000 when 4 then 500000 end from plan_levels where plan_version_id = 1`, [plan.id]);
    await q(`update plan_versions set status = 'active' where id = $1`, [plan.id]);
  }
  for (let i = 0; i < 2; i++) { const mail = `pay-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]); admins.push((await q(`insert into admins (login_id, full_name, email, mobile) values ($1, 'Payer', $2, $2) returning id`, [l.id, mail]))[0].id); }
  let [top] = await q('select id, place_id place, login_id "loginId" from members where place_id = (select id from tree_places where parent_id is null)');
  if (!top) { const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', 'alm9999999', 'x') returning id`), [p] = await q('insert into tree_places default values returning id'); [top] = await q(`insert into members (member_code, login_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ('ALM9999999', $1, $2, 'Top Person', '1980-01-01', '9222222222', 'x', 'x', '234K', current_date, 'green', 'active', now()) returning id, place_id place, login_id "loginId"`, [l.id, p.id]); }
  const [free] = await q(`select n.parent place, n.on_side side from nearest_empty_place($1, 'L') n`, [top.place]); const [owner] = await q('select id from members where place_id = $1', [free.place]); spine = await person({ id: owner.id, place: free.place, loginId: 0 }, free.side, { green: old });
  await until(D(-7));
});
after(async () => { await db.end(); await pool.end(); });

const people: Record<string, P> = {};
test('everybody joins', async () => {
  const p = people;
  // Pairs: example A, tail status, and the weekly limit
  p.a = await root(); await line(p.a, 'L', 3, W(1)); const ar = await line(p.a, 'R', 1, W(1)); await line(ar, 'L', 2, W(2));
  p.tail = await root(); const tl = await line(p.tail, 'L', 1, W(1)); await line(p.tail, 'R', 1, W(1)); await line(tl, 'L', 1, W(2));
  p.limit = await root(); await line(p.limit, 'L', 510, W(1)); await line(p.limit, 'R', 500, W(1));
  // Orange with 2 and 2, Green on day 20, on the last day (30), on day 31 and on day 45
  for (const [name, day] of [['day20', 20], ['day30', 30], ['day31', 31], ['day45', 45]] as const) { const o = p[name] = await root({ orange: W(1), green: addDays(W(1), day - 1) }); await line(o, 'L', 2, W(2)); await line(o, 'R', 2, W(2)); }
  // Too late, but new people come on the same day: one hour before (does not count) and after (counts)
  const late = p.late = await root({ orange: W(0), green: W(6, 2) }), b1 = await person(late, 'L', { green: W(6, 2), hour: '11:00' }), b2 = await person(late, 'R', { green: W(6, 2), hour: '13:00' }); await person(b1, 'L', { green: W(6, 2), hour: '14:00' }); await person(b2, 'R', { green: W(6, 4) });
  p.stays = await root({ orange: W(1) }); await line(p.stays, 'L', 4, W(1)); await line(p.stays, 'R', 4, W(1));
  // Orange with 5 and 3 until day 45: 3 pairs are flushed, 2 stay on the left. After Green, 1 new person on the right makes 1 pair
  const five = p.five = await root({ orange: W(1), green: addDays(W(1), 44) }); await line(five, 'L', 5, W(2)); const fr = await line(five, 'R', 3, W(2)); await line(fr, 'L', 1, W(8));
  // Still Orange long after the limit: new pairs are flushed again every week
  const again = p.again = await root({ orange: W(0) }), al = await line(again, 'L', 2, W(1)); await line(await line(again, 'R', 1, W(1)), 'L', 3, W(6)); await line(al, 'L', 1, W(7));
  // Sponsor: Ramesh is Green, Suresh becomes Green two months later. An Orange sponsor gets it as well, in the same week
  p.ramesh = await root(); await person(p.ramesh, 'L', { orange: W(0), green: W(8) });
  // Ramesh joins as Orange on day 1, Suresh is Green on day 10. Ramesh is Green on day 20, or on day 46
  for (const [name, day] of [['in_time', 20], ['too_late', 46]] as const) { const o = p[name] = await root({ orange: W(0), green: addDays(W(0), day - 1) }); await person(o, 'L', { green: addDays(W(0), 9) }); }
  // Repurchase, two months at 10%, and the month without a purchase
  const r = p.repeat = await root(), rl = p.rl = await line(r, 'L', 1, old), rr = await line(r, 'R', 1, old); await buy(r, D(3), 2000 * RS); await buy(r, D(40), 2000 * RS); await buy(rl, D(4), 5000 * RS); await buy(rr, D(4), 12000 * RS); await buy(rl, D(42), 9000 * RS); await buy(rr, D(42), 1000 * RS);
  const suresh = p.suresh = await root(), ram = p.missed = await line(suresh, 'L', 1, old), other = await line(suresh, 'R', 1, old), mahesh = p.mahesh = await line(ram, 'L', 1, old), ram2 = await line(ram, 'R', 1, old);
  const below = [await line(mahesh, 'L', 1, old), await line(mahesh, 'R', 1, old)]; for (const x of [suresh, mahesh, other, ram2, ...below]) await buy(x, D(5), 3000 * RS); await buy(ram, D(6), 1999 * RS);
  // An Orange member needs ₹1,000 and gets commission too
  p.orange = await root({ orange: D(0) }); for (const side of ['L', 'R'] as const) await buy(await line(p.orange, side, 1, old), D(7), 4000 * RS); await buy(p.orange, D(8), 1000 * RS);
  // Nano card: 10 and 10. Nano bonus: 10 achievers and 10 achievers
  const nano = p.nano = await root(); await line(nano, 'L', 10, W(1)); await line(nano, 'R', 9, W(1)); const extra = await q('select id, place_id place from members where sponsor_id = $1 order by id desc limit 1', [nano.id]); await person(extra[0], 'R', { green: W(2) });
  // 10 and 10 while Orange, all flushed, then Green late, and nobody joins after that: the nano card comes all the same
  p.nanoLate = await root({ orange: W(0), green: W(7) }); for (const side of ['L', 'R'] as const) await line(p.nanoLate, side, 10, W(1));
  const big = p.big = await root(); for (const side of ['L', 'R'] as const) { let at = big; for (let i = 0; i < 10; i++) { at = await person(at, i ? 'L' : side, { green: W(2) }); } await line(at, 'L', 10, W(2)); let up = at; for (let i = 0; i < 10; i++) { await line(up, 'R', 10, W(2)); [up] = await q('select m.id, m.place_id place from members m join tree_places t on t.parent_id = m.place_id where t.id = $1', [up.place]) as any; } }
  // 300 more people anywhere, on any day, with any purchases
  let seed = 11; const rnd = (k: number) => { seed = (seed * 48271) % 2147483647; return seed % k; }, crowd: P[] = [await root()], used = new Set<string>();
  while (crowd.length < 300) { const up = crowd[rnd(crowd.length)]!, side = rnd(2) ? 'L' as const : 'R' as const; if (used.has(up.id + side)) continue; used.add(up.id + side); const orange = rnd(2) ? D(rnd(20)) : undefined, green = rnd(4) ? orange ? addDays(orange, rnd(50)) : D(rnd(55)) : undefined; crowd.push(await person(up, side, { orange: orange ?? (green ? undefined : D(1)), green, sponsor: rnd(3) ? up : crowd[rnd(crowd.length)]! })); }
  for (let i = 0; i < 400; i++) await buy(crowd[rnd(300)]!, D(rnd(58)), (1 + rnd(400)) * 777, (1 + rnd(400)) * 555);
});

test('a week waits until it is over, and the next one until the last one is approved', async () => {
  await until(W(0));                                                                     // whatever lies between the first day of the month and the first Monday
  const at = await period('week', W(0)), first_ = await prepareIncome(midnight(W(1))); assert.ok(first_); assert.equal(first_.from, W(0)); assert.equal(await prepareIncome(midnight(W(1))), undefined);      // prepared, but not approved yet
  await approve(first_.runId); await until(W(1)); assert.ok((await q('select closed_at from periods where id = $1', [at]))[0].closed_at);
  // Ten minutes after midnight, not before
  assert.equal(await prepareIncome(midnight(W(2), 5)), undefined);
  // Rejected: nothing is left behind, and the same amounts are prepared again
  const [one, twin] = await Promise.allSettled([prepareIncome(midnight(W(2))), prepareIncome(midnight(W(2)))]), made = [one, twin].flatMap(x => x.status === 'fulfilled' && x.value ? [x.value] : []); assert.equal(made.length, 1); const first = made[0]!; assert.equal(first.from, W(1));
  const amounts = (run: number) => q('select income_key, amount_paise, reason from incomes where run_id = $1 order by income_key', [run]), before = await amounts(first.runId); assert.ok(before.length > 10);
  await q(`update payout_runs set status = 'rejected', reject_reason = 'Please check' where id = $1`, [first.runId]); assert.equal((await member(people.a!)).total_pairs, 0);
  const again = (await prepareIncome(midnight(W(2))))!; assert.notEqual(again.runId, first.runId); assert.deepEqual(await amounts(again.runId), before); assert.equal((await q('select count(*)::int c from incomes where run_id = $1 and not is_void', [first.runId]))[0].c, 0);
  assert.equal((await member(people.a!)).total_pairs, 0); await approve(again.runId); await prepareIncome(midnight(W(2))); assert.equal((await member(people.a!)).total_pairs, 1);
  // Weeks are never made before the first joining or purchase, and there is no gap after it
  const made_ = await q(`select kind, starts_on::text f, ends_on::text t from periods order by kind, starts_on`), [e] = await q(`select min(p.starts_on)::text f, min(p.ends_on)::text t from team_events e join periods p on p.id = e.period_id`); assert.deepEqual(made_.filter(x => x.t < e.t), []);
  made_.forEach((x, i) => { if (i && made_[i - 1]!.kind === x.kind && x.f <= W(2)) assert.equal(x.f, addDays(made_[i - 1]!.t, 1)); });
  const runs = await until(W(10)); assert.deepEqual(runs.map(r => r.to), runs.map(r => r.to).sort()); assert.ok(runs.filter(r => r.kind === 'month').length >= 2); assert.equal((await until(W(10))).length, 0);
});
test('every example gives the amounts in the rules', async () => {
  const p = people as Record<string, P>;
  assert.deepEqual(await money(p.a!, 'pair'), [1000, 2000]); assert.deepEqual([(await week(p.a!, W(1))).left_carry, (await week(p.a!, W(2))).left_carry], [2, 0]);
  const t1 = await week(p.tail!, W(1)); assert.deepEqual([t1.pairs, t1.tail_completed, t1.left_carry, t1.right_carry], [0, false, 1, 1]); assert.deepEqual(await money(p.tail!, 'pair'), [1000]); assert.deepEqual([(await week(p.tail!, W(2))).left_carry, (await member(p.tail!)).tail_completed_at !== null], [1, true]);
  const l = await week(p.limit!, W(1)); assert.deepEqual([l.pairs, l.earned_paise, l.paid_paise, l.lost_paise, l.left_carry], [500, 500000 * RS, 130000 * RS, 370000 * RS, 10]); assert.deepEqual([(await member(p.limit!)).level_no, (await member(p.limit!)).total_pairs], [4, 500]); assert.deepEqual((await money(p.limit!, 'level_bonus')).sort(), [1000, 5000]);
  assert.deepEqual([await money(p.day20!, 'pair'), await money(p.day30!, 'pair'), await money(p.day31!, 'pair'), await money(p.day45!, 'pair')], [[2000], [2000], [], []]);
  // The limit of day31 and day45 ends in week 5 (its Tuesday is day 30): the pairs are flushed then, also when Green comes a day later
  for (const who of [p.day31!, p.day45!]) { const f = await week(who, W(5)); assert.deepEqual([f.left_brought, f.right_brought, f.left_new, f.flushed_pairs, f.pairs, f.total_pairs], [2, 2, 0, 2, 0, 0]); }
  const f5 = await week(p.five!, W(5)); assert.deepEqual([f5.flushed_pairs, f5.left_carry, f5.right_carry], [3, 2, 0]); assert.deepEqual(await money(p.five!, 'pair'), [1000]); assert.equal((await member(p.five!)).total_pairs, 1);
  assert.deepEqual([(await week(p.again!, W(1))).flushed_pairs, (await week(p.again!, W(4))).flushed_pairs, (await week(p.again!, W(6))).flushed_pairs, (await week(p.again!, W(7))).flushed_pairs], [0, 1, 1, 1]); assert.deepEqual(await money(p.again!, 'pair'), []); assert.equal((await member(p.again!)).total_pairs, 0); assert.deepEqual((await q('select left_greens l, right_greens r from member_carry where member_id = $1', [p.day45!.id]))[0], { l: 0, r: 0 });
  const late = await week(p.late!, W(6)); assert.deepEqual([late.left_new, late.right_new, late.flushed_pairs, late.pairs, late.left_carry, late.right_carry], [2, 2, 0, 2, 0, 0]);
  assert.deepEqual(await money(p.stays!, 'pair'), []); assert.deepEqual((await q('select left_greens l, right_greens r from member_carry where member_id = $1', [p.stays!.id]))[0], { l: 0, r: 0 });
  assert.deepEqual([await money(p.ramesh!, 'sponsor'), await money(p.in_time!, 'sponsor'), await money(p.too_late!, 'sponsor')], [[500], [500], [500]]); assert.equal((await money(p.stays!, 'sponsor')).length, 8);
  const [first] = await q(`select w.period_id p from incomes i join payout_runs w on w.id = i.run_id where i.member_id = $1 and i.kind = 'sponsor'`, [p.in_time!.id]); assert.equal(first.p, await period('week', addDays(W(0), 9)));
  assert.deepEqual(await money(p.repeat!, 'repurchase'), [500, 800]); const m2 = await month(p.repeat!, D(40)); assert.deepEqual([m2.left_brought_paise, m2.right_brought_paise, m2.left_carry_paise, m2.right_carry_paise], [0, 7000 * RS, 1000 * RS, 0]);
  assert.deepEqual([await money(p.suresh!, 'repurchase'), await money(p.missed!, 'repurchase'), await money(p.mahesh!, 'repurchase')], [[300], [], [300]]); const x = await month(p.missed!, D(5)); assert.deepEqual([x.matched_paise, x.commission_paise, x.missed_paise, x.left_carry_paise], [3000 * RS, 0, 300 * RS, 6000 * RS]);
  assert.deepEqual(await money(p.orange!, 'repurchase'), [400]);
  assert.equal((await week(p.nano!, W(1))).nano_achieved, false); assert.equal((await week(p.nano!, W(2))).nano_achieved, true); assert.ok((await member(p.nano!)).nano_achieved_at); assert.deepEqual(await money(p.nano!, 'nano_bonus'), []);
  assert.deepEqual([(await week(p.nanoLate!, W(7))).nano_achieved, (await member(p.nanoLate!)).nano_achieved_at !== null, (await member(p.nanoLate!)).total_pairs], [true, true, 0]);
  assert.deepEqual(await money(p.big!, 'nano_bonus'), [10000]); assert.ok((await member(p.big!)).nano_bonus_at);
});
test('all results agree with a slow and simple calculation, person by person', async () => {
  const places = new Map((await q('select id, parent_id p, side from tree_places')).map(t => [t.id, t])), all = await q('select id, place_id place, sponsor_id s, type, green_at g, upgrade_deadline::text d, total_pairs tp, tail_completed_at is not null tail, nano_achieved_at is not null nano from members where place_id is not null'), byId = new Map(all.map(m => [m.id, m])), byPlace = new Map(all.map(m => [m.place, m]));
  const periods = await q(`select p.id, p.kind, p.starts_on::text f, p.ends_on::text t, r.id run from periods p join payout_runs r on r.period_id = p.id and r.applied_at is not null order by r.id`), weeks = periods.filter(p => p.kind === 'week'), months = periods.filter(p => p.kind === 'month'), order = new Map(weeks.map((w, i) => [w.id, i]));
  const greens = (await q(`select member_id m, period_id p from team_events where kind = 'green' order by happened_at, id`)).map((e, no) => ({ ...e, no, week: order.get(e.p) ?? 1e9 })), own = new Map(greens.map(e => [e.m, e])), teams = new Map(all.map(m => [m.id, [] as any[]]));
  const climb = (place: number, f: (m: any, side: string) => void) => { for (let t = places.get(place)!; t.p; t = places.get(t.p)!) f(byPlace.get(t.p), t.side); };
  for (const e of greens) climb(byId.get(e.m)!.place, (m, side) => teams.get(m.id)!.push({ ...e, side }));
  const india = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), isLate = (m: any) => m.d !== null && m.g !== null && india(m.g) > m.d;
  const saved = new Map((await q('select w.* from weekly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null')).map(w => [`${w.run_id}:${w.member_id}`, w])), expected = new Set<string>(); let compared = 0;
  for (const m of all) {
    let waiting: any[] = [], pairs = 0, tail = false; const me = own.get(m.id), team = teams.get(m.id)!;
    weeks.forEach((w, i) => {
      const fresh = team.filter(g => g.week === i), had = [...waiting]; waiting.push(...fresh);
      const green = m.type === 'green' && (!me || me.week <= i); let flushed = 0;
      const flush = (before: any[]) => { const l = before.filter(g => g.side === 'L'), r = before.filter(g => g.side === 'R'); flushed = Math.min(l.length, r.length); const gone = new Set([...l.slice(0, flushed), ...r.slice(0, flushed)]); waiting = waiting.filter(g => !gone.has(g)); };
      if (!green && m.d !== null && m.d <= w.t) flush(waiting); else if (me?.week === i && isLate(m)) flush(waiting.filter(g => g.no < me.no));
      const L = waiting.filter(g => g.side === 'L'), R = waiting.filter(g => g.side === 'R'); if (green && L.length && R.length && L.length + R.length > 2) tail = true;
      const now = green && tail ? Math.min(L.length, R.length) : 0; waiting = [...L.slice(now), ...R.slice(now)]; pairs += now;
      const row = saved.get(`${w.run}:${m.id}`); if (!row) { assert.ok(!fresh.length && !now && !flushed, `member ${m.id} has no row in week ${w.f}`); return; }
      const count = (list: any[], s: string) => list.filter(g => g.side === s).length; compared++;
      assert.deepEqual([row.left_brought, row.right_brought, row.left_new, row.right_new, row.flushed_pairs, row.pairs, row.left_carry, row.right_carry, row.total_pairs, row.tail_completed], [count(had, 'L'), count(had, 'R'), count(fresh, 'L'), count(fresh, 'R'), flushed, now, count(waiting, 'L'), count(waiting, 'R'), pairs, tail], `member ${m.id}, week ${w.f}`);
    });
    assert.deepEqual([m.tp, m.tail], [pairs, tail]);
    // Sponsor income: in which week it is paid, if it is paid
    if (m.s && me && me.week < 1e9) { if (byId.get(m.s)!.type !== 'red') expected.add(`${m.s}:sponsor:${m.id}:${weeks[me.week]!.run}`); }
  }
  assert.deepEqual(new Set((await q(`select member_id || ':' || income_key || ':' || run_id k from incomes where kind = 'sponsor' and not is_void`)).map(i => i.k)), expected); assert.ok(compared > 1500 && expected.size > 200, `${compared} weeks, ${expected.size} sponsor incomes`);
  // Months
  const carry = new Map<string, number>(), buys = await q(`select place_id place, period_id p, dp_paise dp from team_events where kind = 'repurchase'`), paid = await q(`select member_id m, to_char(paid_at at time zone 'Asia/Kolkata', 'YYYY-MM') mon, sum(items_paise) s from orders where kind = 'member' and paid_at is not null group by 1, 2`); let checked = 0;
  for (const mon of months) {
    const sums = new Map<string, number>(); for (const b of buys.filter(b => b.p === mon.id)) climb(b.place, (m, side) => sums.set(m.id + side, (sums.get(m.id + side) ?? 0) + b.dp));
    const result = new Map((await q('select * from monthly_results where run_id = $1', [mon.run])).map(r => [r.member_id, r]));
    for (const m of all) {
      const L = (carry.get(m.id + 'L') ?? 0) + (sums.get(m.id + 'L') ?? 0), R = (carry.get(m.id + 'R') ?? 0) + (sums.get(m.id + 'R') ?? 0), least = Math.min(L, R), r = result.get(m.id); carry.set(m.id + 'L', L - least); carry.set(m.id + 'R', R - least);
      if (!r) { assert.ok(!sums.has(m.id + 'L') && !sums.has(m.id + 'R')); continue; } checked++;
      const need = m.type === 'green' && india(m.g) <= mon.t ? 200000 : 100000, own = paid.find(p => p.m === m.id && p.mon === mon.f.slice(0, 7))?.s ?? 0, full = Math.floor(least * r.commission_bp / 10000);
      assert.deepEqual([r.matched_paise, r.left_carry_paise, r.right_carry_paise, r.minimum_paise, Number(r.own_purchase_paise), r.commission_paise, r.missed_paise], [least, L - least, R - least, need, Number(own), own >= need ? full : 0, own >= need ? 0 : full], `member ${m.id}, month ${mon.f}`);
    }
  }
  assert.ok(checked > 200, `${checked} months`);
  const [x] = await q(`select (select count(*)::int from (select income_key from incomes where not is_void group by 1 having count(*) > 1) x) twice, (select count(*)::int from weekly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null left join incomes i on i.run_id = w.run_id and i.member_id = w.member_id and i.kind = 'pair' where w.paid_paise <> coalesce(i.amount_paise, 0)) pair,
    (select count(*)::int from monthly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null left join incomes i on i.run_id = w.run_id and i.member_id = w.member_id and i.kind = 'repurchase' where w.commission_paise <> coalesce(i.amount_paise, 0)) repeat`); assert.deepEqual(x, { twice: 0, pair: 0, repeat: 0 });
});

// ----- 3. The APIs -----

test('earnings: totals of a month, every entry with its reason, and nothing before approval', async () => {
  const p = people as Record<string, P>, ram = await inside(p.repeat!), first = D(0).slice(0, 7), jan = ok(await ram.get(`/api/member/earnings?month=${first}`)); assert.equal(jan.month, first); assert.equal(jan.repurchasePaise, 500 * RS); assert.equal(jan.totalPaise, jan.sponsorPaise + jan.pairPaise + jan.repurchasePaise + jan.bonusPaise); assert.deepEqual(jan.list.filter((x: any) => x.kind === 'repurchase').map((x: any) => [x.period, x.from, x.amountPaise]), [['month', D(0), 500 * RS]]);
  const rep = ok(await ram.get('/api/member/earnings?kind=repurchase')).list; assert.deepEqual(rep.map((x: any) => [x.paidPaise, x.leftSavedPaise, x.rightSavedPaise]), [[800 * RS, 1000 * RS, 0], [500 * RS, 0, 7000 * RS]]); assert.equal(rep[1].words, '₹500, which is 10% of ₹5,000. ₹7,000 on your right is saved for next month.');
  const [missed] = ok(await (await inside(p.missed!)).get('/api/member/earnings?kind=repurchase')).list; assert.equal(missed.paidPaise, 0); assert.match(missed.words, /^₹300 was not paid, because the \w+ purchase was not made\. ₹6,000 on your left is saved/);
  const [w] = ok(await (await inside(p.limit!)).get('/api/member/earnings?kind=pair')).list; assert.match(w.words, /You earned ₹5,00,000\. The weekly limit is ₹1,30,000, so ₹3,70,000 is not paid\. 10 people on your left are saved/); const bonus = ok(await (await inside(p.limit!)).get('/api/member/earnings?kind=bonus')).list; assert.ok(bonus.some((b: any) => b.words === '₹5,000, because you reached the level Pearl Executive.')); assert.ok(ok(await (await inside(p.big!)).get('/api/member/earnings?kind=bonus')).list.some((b: any) => /^₹10,000, because you have \d+ nano card members on your left and \d+ on your right\.$/.test(b.words)));
  const sp = ok(await (await inside(p.in_time!)).get('/api/member/earnings?kind=sponsor')).list; assert.equal(sp.length, 1); assert.match(sp[0].words, /^₹500, because Person \d+ became Green on \d+ \w+\.$/); assert.ok(sp[0].person.code); await q(`update members set language = 'gu' where id = $1`, [p.in_time!.id]); assert.match(ok(await (await inside(p.in_time!)).get('/api/member/earnings?kind=sponsor')).list[0].words, /ગ્રીન બન્યા/);
  // 50 on a page, without missing or repeating anyone
  old = W(10); const many = await root({ green: W(10) }); await line(many, 'L', 120, W(11)); const b = await inside(many); const [run] = await q(`select id from payout_runs order by id desc limit 1`); assert.ok(run);
  const prepared = await (async () => { for (let r = await prepareIncome(midnight(W(12))); r; r = await prepareIncome(midnight(W(12)))) { if (r.from === W(11)) return r; await approve(r.runId); } })(); assert.ok(prepared); assert.equal(ok(await b.get('/api/member/earnings?kind=sponsor')).list.length, 0); assert.equal(ok(await b.get('/api/member/earnings?kind=pair')).list.length, 0);
  await approve(prepared.runId); const seen: number[] = []; let next: number | null = null, pages = 0; do { const r: any = ok(await b.get(`/api/member/earnings?kind=sponsor${next ? `&before=${next}` : ''}`)); seen.push(...r.list.map((x: any) => x.person.code)); next = r.next; pages++; } while (next); assert.deepEqual([seen.length, new Set(seen).size, pages], [120, 120, 3]);
  for (const bad of ['month=2027-13', 'month=x', 'kind=all', 'kind=pair&month=2027-01', 'before=5', 'kind=pair&before=0']) refused(await ram.get(`/api/member/earnings?${bad}`), 400, 'CHECK_DETAILS'); refused(await new Browser().get('/api/member/earnings'), 401, 'LOGIN_NEEDED'); assert.equal(ok(await ram.get('/api/member/earnings')).totalPaise, 0);
});
test('home: this month, required purchase, level, tail status, nano card and what is waiting', async () => {
  const p = people as Record<string, P>, home = async (x: P) => ok(await (await inside(x)).get('/api/member/home')).home;
  const l = await home(p.limit!); assert.deepEqual([l.type, l.level.name, l.level.pairs, l.level.next.pairsLeft, l.tail, l.nano.status], ['green', 'Pearl Executive', 500, 500, 'completed', 'completed']); assert.deepEqual(l.requiredPurchase, { neededPaise: 2000 * RS, boughtPaise: 0, isComplete: false }); assert.equal(l.waiting, null); assert.equal((await home(p.tail!)).nano.status, 'pending');
  // An Orange member of today, with 2 Greens on each side: they see what they get by becoming Green in time
  const [d] = await q(`select (now() at time zone 'Asia/Kolkata')::date::text today, to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM') mon`), o = (old = W(20), await root({ orange: addDays(d.today, -10) })); await line(o, 'L', 2, W(20)); await line(o, 'R', 2, W(20)); await countTeams(false);
  const h = await home(o); assert.deepEqual([h.type, h.waiting.pairs, h.waiting.amountPaise, h.waiting.daysLeft, h.waiting.words], ['orange', 2, 2000 * RS, 20, '₹2,000 is waiting for you. Become Green in 20 days to get it.']); assert.equal(h.neededForGreenPaise, 8990 * RS); assert.equal(h.requiredPurchase.neededPaise, 1000 * RS);
  // This month's team purchases and the rating. The worker counts them
  const saved = known.get('month' + d.mon + '-01'); const [now] = saved ? [{ id: saved }] : await q(`insert into periods (kind, starts_on, ends_on) values ('month', $1::date, $1::date + interval '1 month' - interval '1 day') on conflict (kind, starts_on) do update set kind = excluded.kind returning id`, [`${d.mon}-01`]); await q('update periods set closed_at = null where id = $1', [now!.id]);
  const greens = await q('select id, place_id from members where sponsor_id = $1 order by id', [o.id]); for (const [i, g] of [greens[0], greens.at(-1)].entries()) await q(`insert into team_events (event_key, kind, place_id, member_id, dp_paise, period_id, period_kind) values ($1, 'repurchase', $2, $3, $4, $5, 'month')`, [`t${randomUUID()}`, g!.place_id, g!.id, (i + 1) * 120000, now!.id]);
  await countTeams(false); const t = (await home(o)).team; assert.deepEqual([t.leftPaise, t.rightPaise, t.rating], [120000, 240000, 'good']); assert.equal((await countTeams(false)).changed, 0);
  const slow = await q(`with recursive e as (select t.id place, t.parent_id p, t.side, x.s from tree_places t join (select place_id, sum(dp_paise) s from team_events where period_id = $1 group by 1) x on x.place_id = t.id union all select t.id, t.parent_id, t.side, e.s from e join tree_places t on t.id = e.p),
    x as (select p, sum(s) filter (where side = 'L') l, sum(s) filter (where side = 'R') r from e where p is not null group by 1) select count(*)::int c from team_counts c left join x on x.p = c.place_id where (coalesce(x.l, 0), coalesce(x.r, 0)) is distinct from (c.left_month_paise, c.right_month_paise)`, [now!.id]); assert.equal(slow[0].c, 0);
  const c = new Browser(); ok(await c.post('/api/store/register', { fullName: 'Neha Desai', mobile: String(9850000000 + n), password: 'Green-Mango-42' })); refused(await c.get('/api/member/home'), 403, 'NOT_ALLOWED'); refused(await new Browser().get('/api/member/home'), 401, 'LOGIN_NEEDED');
});
test('payout receipt: every income with its reason and both sides of the match', async () => {
  const p = people as Record<string, P>, open = async (who: P, paper: string) => { const b = await inside(who), r = await fetch(`${process.env.API}/api/member/papers/${paper}`, { headers: { cookie: `almighty_session=${b.cookies.get('almighty_session')}` } }); return { status: r.status, text: await r.text() }; };
  const of = async (who: P, kind: 'week' | 'month', day: string) => (await q('select o.id from payouts o join payout_runs r on r.id = o.run_id where o.member_id = $1 and r.period_id = $2 and r.status in ($3, $4)', [who.id, await period(kind, day), 'approved', 'completed']))[0].id as number;
  const id = await of(p.limit!, 'week', W(1)), pay = await open(p.limit!, `receipt-${id}`); assert.equal(pay.status, 200); for (const part of [`PAY-${String(id).padStart(7, '0')}`, 'Left 510, right 500. You earned ₹5,00,000. The weekly limit is ₹1,30,000', '1,30,000.00', 'Sponsor income', 'Held until your KYC is approved']) assert.ok(pay.text.includes(part), part); assert.equal(pay.text.match(/became Green on/g)!.length, (await q(`select 1 from incomes i join payouts o on o.run_id = i.run_id and o.member_id = i.member_id where o.id = $1 and i.kind = 'sponsor'`, [id])).length);
  const m = await open(p.repeat!, `receipt-${await of(p.repeat!, 'month', D(3))}`); for (const part of ['Left ₹5,000, right ₹12,000. ₹500, which is 10% of ₹5,000.', 'Repurchase commission', '500.00']) assert.ok(m.text.includes(part), part);
  const big = await open(p.big!, `receipt-${(await q(`select o.id from payouts o join incomes i on i.run_id = o.run_id and i.member_id = o.member_id where i.member_id = $1 and i.kind = 'nano_bonus' and not i.is_void`, [p.big!.id]))[0].id}`); assert.match(big.text, /₹10,000, because you have \d+ nano card members/);
  // An Orange sponsor has a receipt too, in the own language. Nobody can open the receipt of another member
  assert.match((await open(p.in_time!, `receipt-${await of(p.in_time!, 'week', addDays(W(0), 9))}`)).text, /ચુકવણી રસીદ/); assert.equal((await open(p.repeat!, `receipt-${id}`)).status, 404); for (const bad of ['receipt-0', 'receipt-x', 'receipt-', 'receipt-99999999']) assert.equal((await open(p.repeat!, bad)).status, 404);
});
test('settings: the rating bands are checked, and a bonus without rules is refused', async () => {
  const { planChanges } = await import('../src/server/plans.ts'), good = (x: unknown) => planChanges.safeParse(x).success;
  assert.equal(good({ teamRatingRules: { goodFromPaise: 1000, excellentFromPaise: 5000 } }), true); assert.equal(good({ teamRatingRules: { goodFromPaise: 5000, excellentFromPaise: 1000 } }), false); assert.equal(good({ teamRatingRules: { poor: 1 } }), false); assert.equal(good({ performanceBonusRules: { x: 1 } }), false); assert.equal(good({ performanceBonusRules: null }), true);
});
