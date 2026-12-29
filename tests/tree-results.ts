// What does a member get after 1, 100, 1,000 or 50,000 pairs? About 1.5 lakh made-up people join over 13 months, in many
// different ways. The real calculation runs for every week and month, and every result is compared with (1) the amounts
// written by hand below, and (2) a second, simple calculation that shares no code with the real one.
// Run: npm run test:tree        It empties the local test database first.
import { randomUUID } from 'node:crypto';
import { countTeams } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { prepareIncome } from '../src/server/income.ts';
import { addDays, periodOf } from '../src/server/periods.ts';
import { Browser, db, ok } from './client.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, T0 = performance.now(), RS = 100;
const say = (t: string) => console.log(`[${((performance.now() - T0) / 1000).toFixed(0).padStart(4)} s] ${t}`), inr = (n: number) => n.toLocaleString('en-IN');
let good = 0; const bad: string[] = [];
const same = (what: string, got: unknown, want: unknown) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) good++; else { bad.push(`${what}: got ${g}, expected ${w}`); if (bad.length <= 40) console.log(`  WRONG  ${bad.at(-1)}`); } };

// ----- The people -----
type P = { id: number; up: number; side: 'L' | 'R' | null; sponsor: number; green?: string; orange?: string; type: 'green' | 'orange' | 'red'; pan: string; kyc?: boolean; blocked?: boolean; week?: number };
type Side = 'L' | 'R';
const today = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d as string;
const start = addDays(periodOf('month', addDays(today, 62), 7).to, 1), monday = addDays(periodOf('week', start, 7).to, 1), old = addDays(start, -2);
const W = (week: number, day = 2) => addDays(monday, week * 7 + day), at = (d: string) => Date.parse(d.length > 10 ? d : `${d}T12:00:00+05:30`), india = (d: string) => d.slice(0, 10);
const all: P[] = [{ id: 0 } as P];
const add = (up: number, side: Side | null, o: Partial<P> = {}): P => { const id = all.length, p: P = { id, up, side, sponsor: o.sponsor ?? up, type: o.green ? 'green' : o.orange ? 'orange' : 'red', pan: `PAN${id}`, ...o }; all.push(p); return p; };
let spine = add(0, null, { green: old });
const root = (o: Partial<P> = { green: old }) => { const r = add(spine.id, 'L', { kyc: true, ...o }); spine = add(spine.id, 'R', { green: old }); return r; };
/** Free places for each side of a member. "even" fills the tree level by level, "line" makes one long line, "zigzag" turns every time. */
const free = new Map<string, { up: number; side: Side }[]>(), head = new Map<string, number>();
function grow(r: P, side: Side, n: number, o: Partial<P>, shape: 'even' | 'line' | 'zigzag' = 'even') {
  const key = r.id + side; if (!free.has(key)) { free.set(key, [{ up: r.id, side }]); head.set(key, 0); }
  const list = free.get(key)!; let h = head.get(key)!, last!: P;
  for (let i = 0; i < n; i++) { const f = list[h++]!, p = last = add(f.up, f.side, { sponsor: f.up, ...o });
    if (p.type !== 'red') list.push(...(shape === 'even' ? [{ up: p.id, side: 'L' as const }, { up: p.id, side: 'R' as const }] : [{ up: p.id, side: shape === 'line' ? side : f.side === 'L' ? 'R' as const : 'L' as const }])); }
  head.set(key, h); return last;
}
const both = (r: P, n: number, week: number, more: Partial<P> = {}, shape?: 'even' | 'line' | 'zigzag') => { grow(r, 'L', n, { green: W(week), ...more }, shape); grow(r, 'R', n, { green: W(week), ...more }, shape); };

// ----- The conditions, with the result written by hand -----
type Want = { pairs: number; paid: number; lost: number; level: string; left: number; right: number; flushed?: number; sponsor?: number };
const cases: { group: string; name: string; who: P; want: Want }[] = [];
const one = (group: string, name: string, who: P, want: Want) => cases.push({ group, name, who, want });
const E = 'Emerald Executive', RU = 'Ruby Distributor', PE = 'Pearl Executive', SI = 'Silver Executive', RI = 'Rising Star';

for (const [n, paid, level] of [[1, 0, RU], [2, 2000, RU], [99, 99000, RU], [100, 100000, RI], [129, 129000, RI], [130, 130000, RI], [131, 130000, RI], [250, 130000, SI], [500, 130000, PE], [1000, 130000, E], [2500, 130000, 'Gold Executive']] as const) {
  const r = root(); both(r, n, 1); one('A. All pairs in one week', `${inr(n)} left and ${inr(n)} right`, r, n === 1 ? { pairs: 0, paid: 0, lost: 0, level, left: 1, right: 1 } : { pairs: n, paid, lost: n * 1000 - paid, level, left: 0, right: 0 });
}
{ let r = root(); for (let w = 1; w <= 10; w++) both(r, 100, w); one('B. 1,000 pairs in different ways', '100 pairs each week, 10 weeks', r, { pairs: 1000, paid: 1000000, lost: 0, level: E, left: 0, right: 0 });
  r = root(); for (let w = 1; w <= 8; w++) both(r, w < 8 ? 130 : 90, w); one('B. 1,000 pairs in different ways', '130 pairs each week, 8 weeks', r, { pairs: 1000, paid: 1000000, lost: 0, level: E, left: 0, right: 0 });
  r = root(); for (let w = 1; w <= 5; w++) both(r, 200, w); one('B. 1,000 pairs in different ways', '200 pairs each week, 5 weeks', r, { pairs: 1000, paid: 650000, lost: 350000, level: E, left: 0, right: 0 });
  r = root(); grow(r, 'L', 1000, { green: W(1) }); grow(r, 'R', 1000, { green: W(6) }); one('B. 1,000 pairs in different ways', '1,000 left first, 1,000 right five weeks later', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 0, right: 0 });
  r = root(); grow(r, 'L', 1000, { green: W(1) }); for (let w = 2; w <= 11; w++) grow(r, 'R', 100, { green: W(w) }); one('B. 1,000 pairs in different ways', '1,000 left first, then 100 right each week', r, { pairs: 1000, paid: 1000000, lost: 0, level: E, left: 0, right: 0 }); }
{ let r = root(); grow(r, 'L', 1000, { green: W(1) }); one('C. The two sides are not equal', '1,000 left, 0 right', r, { pairs: 0, paid: 0, lost: 0, level: RU, left: 1000, right: 0 });
  r = root(); grow(r, 'L', 1000, { green: W(1) }); grow(r, 'R', 1, { green: W(1) }); one('C. The two sides are not equal', '1,000 left, 1 right', r, { pairs: 1, paid: 1000, lost: 0, level: RU, left: 999, right: 0 });
  r = root(); grow(r, 'L', 1500, { green: W(1) }); grow(r, 'R', 1000, { green: W(1) }); one('C. The two sides are not equal', '1,500 left, 1,000 right', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 500, right: 0 });
  r = root(); grow(r, 'L', 1500, { green: W(1) }); grow(r, 'R', 1000, { green: W(1) }); grow(r, 'R', 500, { green: W(2) }); one('C. The two sides are not equal', '1,500 left, 1,000 right, then 500 more right', r, { pairs: 1500, paid: 260000, lost: 1240000, level: E, left: 0, right: 0 });
  r = root(); both(r, 1, 1); grow(r, 'L', 1, { green: W(3) }); one('C. The two sides are not equal', '1 and 1, then 1 more left two weeks later', r, { pairs: 1, paid: 1000, lost: 0, level: RU, left: 1, right: 0 }); }
{ let r = root(); both(r, 1000, 1, {}, 'line'); one('D. Shape of the tree', '1,000 and 1,000 in two long lines (1,000 deep)', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 0, right: 0 });
  r = root(); both(r, 1000, 1, {}, 'zigzag'); one('D. Shape of the tree', '1,000 and 1,000 in zigzag lines', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 0, right: 0 });
  r = root(); both(r, 1000, 1, { sponsor: r.id }); one('D. Shape of the tree', '1,000 and 1,000, all brought in by the member', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 0, right: 0, sponsor: 1000000 }); }
{ const G = 'E. The member is Orange', o = (day: number) => ({ orange: W(0, 0), green: W(0, day - 1) });
  let r = root(o(30)); both(r, 1000, 2); one(G, '1,000 pairs waiting, Green on day 30', r, { pairs: 1000, paid: 130000, lost: 870000, level: E, left: 0, right: 0 });
  r = root(o(28)); for (let w = 0; w < 4; w++) both(r, 130, w); one(G, '130 pairs each week for 4 weeks, Green on day 28', r, { pairs: 520, paid: 130000, lost: 390000, level: PE, left: 0, right: 0 });
  r = root(o(31)); both(r, 1000, 2); one(G, '1,000 pairs waiting, Green on day 31 (one day late)', r, { pairs: 0, paid: 0, lost: 0, level: RU, left: 0, right: 0, flushed: 1000 });
  r = root({ orange: W(0, 0) }); both(r, 1000, 2); both(r, 50, 9); one(G, '1,000 pairs, then 50 more, never Green', r, { pairs: 0, paid: 0, lost: 0, level: RU, left: 0, right: 0, flushed: 1050 });
  r = root(o(60)); grow(r, 'L', 1200, { green: W(2) }); grow(r, 'R', 1000, { green: W(2) }); grow(r, 'R', 100, { green: W(10) }); one(G, '1,200 left and 1,000 right, Green on day 60, then 100 new right', r, { pairs: 100, paid: 100000, lost: 0, level: RI, left: 100, right: 0, flushed: 1000 });
  r = root(o(60)); both(r, 10, 2); one(G, '10 and 10, Green on day 60, nobody joins after that', r, { pairs: 0, paid: 0, lost: 0, level: RU, left: 0, right: 0, flushed: 10 }); }
const lateNano = cases.at(-1)!.who;
{ const G = 'F. Who is in the team'; let r = root(); for (const s of ['L', 'R'] as const) { grow(r, s, 500, { green: W(1) }); grow(r, s, 500, { orange: W(1) }); } one(G, '500 Green and 500 Orange on each side', r, { pairs: 500, paid: 130000, lost: 370000, level: PE, left: 0, right: 0 });
  r = root(); for (const s of ['L', 'R'] as const) { grow(r, s, 100, { green: W(1) }); grow(r, s, 90, {}); } one(G, '100 Green and 90 Red on each side', r, { pairs: 100, paid: 100000, lost: 0, level: RI, left: 0, right: 0 });
  r = root(); for (const s of ['L', 'R'] as const) { grow(r, s, 90, { green: W(1) }); grow(r, s, 10, { green: W(1), blocked: true }); } one(G, '100 Green on each side, 10 of them blocked later', r, { pairs: 100, paid: 100000, lost: 0, level: RI, left: 0, right: 0 });
  r = root(); for (const s of ['L', 'R'] as const) grow(r, s, 200, { orange: W(1), green: W(9) }); one(G, '200 Orange on each side, all Green in week 9', r, { pairs: 200, paid: 130000, lost: 70000, level: RI, left: 0, right: 0 }); }
// One person with 7 accounts, a member without KYC, a blocked member
const seven = Array.from({ length: 7 }, (_, i) => { const r = root({ green: old, pan: 'SEVEN' }); both(r, 200, 1); one('G. Special members', `One person, account ${i + 1} of 7: 200 pairs`, r, { pairs: 200, paid: 130000, lost: 70000, level: RI, left: 0, right: 0 }); return r; });
const noKyc = root({ green: old, kyc: false }); for (let w = 1; w <= 3; w++) both(noKyc, 100, w); one('G. Special members', 'No KYC: 100 pairs a week for 3 weeks', noKyc, { pairs: 300, paid: 300000, lost: 0, level: SI, left: 0, right: 0 });
const blocked = root({ green: old, blocked: true }); both(blocked, 100, 1); one('G. Special members', 'Blocked by the admin: 100 pairs', blocked, { pairs: 100, paid: 100000, lost: 0, level: RI, left: 0, right: 0 });

// One member who goes through all 11 levels: in each month first exactly the needed pairs, then one less than the next level
const LEVELS = [['Ruby Distributor', 0, 1000], ['Rising Star', 100, 1000], ['Silver Executive', 250, 950], ['Pearl Executive', 500, 850], ['Emerald Executive', 1000, 800], ['Gold Executive', 2500, 700], ['Platinum Executive', 5000, 650], ['Diamond Executive', 10000, 500], ['Blue Diamond Executive', 20000, 400], ['Royal Diamond Executive', 40000, 300], ['Crown Diamond Executive', 50000, 300]] as const;
const climber = root(), months = LEVELS.map((_, i) => { let d = start; for (let k = 0; k < i; k++) d = addDays(periodOf('month', d, 7).to, 1); return d; }), steps: { week: string; total: number }[] = [];
let have = 0; for (const [i, l] of LEVELS.entries()) { const w = addDays(periodOf('week', months[i]!, 7).to, 1); for (const [k, total] of [l[1], (LEVELS[i + 1]?.[1] ?? 50101) - 1].entries()) { const d = addDays(w, 7 * k + 2), n = total - have; if (n > 0) { grow(climber, 'L', n, { green: d }); grow(climber, 'R', n, { green: d }); have = total; steps.push({ week: d, total }); } } }
// The settings are changed later: ₹1,200 for a pair and a limit of ₹2,00,000, from the month after all levels
const changeOn = addDays(periodOf('month', months.at(-1)!, 7).to, 1), after_ = addDays(periodOf('week', changeOn, 7).to, 1), changed = root();
both(changed, 0, 0); for (const d of [addDays(after_, -7 * 3 + 2), addDays(after_, 2)]) { grow(changed, 'L', 1000, { green: d }); grow(changed, 'R', 1000, { green: d }); }
one('H. New settings', '1,000 pairs with ₹1,000 and limit ₹1,30,000, later 1,000 pairs with ₹1,200 and limit ₹2,00,000', changed, { pairs: 2000, paid: 330000, lost: 1870000, level: E, left: 0, right: 0 });
const lastDay = addDays(after_, 7);
// 15,000 people anywhere, on any day, as Green, Orange, Orange and later Green, or Red
let seed = 2027; const rnd = (k: number) => { seed = (seed * 48271) % 2147483647; return seed % k; }, crowd = [root()], used = new Set<string>();
while (crowd.length < 15000) { const up = crowd[rnd(3) ? rnd(crowd.length) : Math.max(0, crowd.length - 1 - rnd(40))]!, side = rnd(5) < 3 ? 'L' as const : 'R' as const; if (up.type === 'red' || used.has(up.id + side)) continue; used.add(up.id + side);
  const k = rnd(10), day = addDays(start, rnd(110)), hour = (d: string) => `${d}T${String(8 + rnd(12)).padStart(2, '0')}:${String(10 + rnd(49))}:00+05:30`; crowd.push(add(up.id, side, { sponsor: rnd(3) ? up.id : crowd[rnd(crowd.length)]!.id, kyc: rnd(3) > 0, ...(k < 5 ? { green: hour(day) } : k < 8 ? { orange: day, green: hour(addDays(day, 1 + rnd(60))) } : k < 9 ? { orange: day } : {}) })); for (const c of [crowd.at(-1)!]) if (all[c.sponsor]!.type === 'red') c.sponsor = up.id; }

// Purchases: the climber's two teams buy for ₹1,00,000 each month. Other members and the crowd buy anything
type Buy = { who: number; day: string; paid: number; dp: number }; const buys: Buy[] = [], child = (r: P, s: Side) => all.find(p => p.up === r.id && p.side === s)!;
const climbL = child(climber, 'L').id, climbR = child(climber, 'R').id; for (const m of months) { const d = addDays(m, 5); buys.push({ who: climber.id, day: d, paid: 2000 * RS, dp: 2000 * RS }, { who: climbL, day: d, paid: 100000 * RS, dp: 100000 * RS }, { who: climbR, day: d, paid: 100000 * RS, dp: 100000 * RS }); }
for (let i = 0; i < 20000; i++) { const p = crowd[rnd(crowd.length)]!; if (p.type !== 'red') buys.push({ who: p.id, day: addDays(start, rnd(140)), paid: (1 + rnd(900)) * 777, dp: (1 + rnd(900)) * 555 }); }
say(`${inr(all.length - 1)} people and ${inr(buys.length)} purchases, ${cases.length} written conditions`);

// ----- Saving them. The joining checks are off while loading, so the shape is made here -----
const size = all.length, depth = new Int32Array(size), open = new Int32Array(size), kid = [new Int32Array(size), new Int32Array(size)], childOpen = [new Int32Array(size), new Int32Array(size)];
for (let i = 1; i < size; i++) { const p = all[i]!; if (p.up) { depth[i] = depth[p.up]! + 1; const s = p.side === 'R' ? 1 : 0; if (kid[s]![p.up] || p.up >= i || all[p.up]!.type === 'red') throw Error(`the made-up tree is wrong at ${i}`); kid[s]![p.up] = i; } }
for (let i = size - 1; i > 0; i--) { const p = all[i]!, o = p.type === 'red' ? [] : [0, 1].map(s => kid[s]![i] ? childOpen[s]![i]! : depth[i]! + 1).filter(Boolean); open[i] = o.length ? Math.min(...o) : 0; if (p.up) childOpen[p.side === 'R' ? 1 : 0]![p.up] = open[i]!; }
const bulk = async (sql: string, list: unknown[][]) => { for (let i = 0; i < list.length; i += 20000) { const part = list.slice(i, i + 20000); await q(sql, part[0]!.map((_, k) => part.map(r => r[k]))); } }, people = all.slice(1), ts = (d?: string) => d ? new Date(at(d)) : null;
for (const [day, pair, limit] of [['2020-01-02', 1000, 130000], [changeOn, 1200, 200000]] as const) {
  const [v] = await q(`insert into plan_versions (effective_from, green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, week_closes_on, red_valid_days, orange_upgrade_days, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, max_accounts_per_pan, max_accounts_per_mobile, tds_bp) values ($1, 899000, 200000, 50000, $2, $3, 7, 15, 30, 100000, 10, 50000, 10, 1000000, 7, 7, 200) returning id`, [day, pair * RS, limit * RS]);
  await bulk(`insert into plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise, level_bonus_paise) select * from unnest($1::bigint[], $2::smallint[], $3::text[], $4::int[], $5::int[], $6::bigint[], $7::bigint[])`, LEVELS.map((l, i) => [v.id, i + 1, l[0], l[1], l[2], 2000 * RS, i ? i * 1000 * RS : null])); await q(`update plan_versions set status = 'active' where id = $1`, [v.id]);
}
const checks = async (on: boolean) => { for (const t of ['tree_places', 'members', 'team_events']) await q(`alter table ${t} ${on ? 'enable' : 'disable'} trigger user`); };
await q('set synchronous_commit = off'); await checks(false);
await bulk('insert into tree_places (id, parent_id, side, depth, open_depth) overriding system value select * from unnest($1::bigint[], $2::bigint[], $3::text[], $4::int[], $5::int[])', people.map(p => [p.id, p.up || null, p.side, depth[p.id], open[p.id] || null]));
const L0 = 1_000_000; await bulk(`insert into logins (id, kind, login_name, password_hash) overriding system value select i, 'member', 'alm' || i, 'x' from unnest($1::bigint[]) i`, people.map(p => [L0 + p.id]));
await bulk(`insert into members (id, member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, blocked_reason, orange_at, upgrade_deadline, green_at)
  overriding system value select i, 'ALM' || lpad(i::text, 7, '0'), $2 + i, s, i, 'Person ' || i, '1990-01-01', '9' || lpad(i::text, 9, '0'), h::bytea, 'x', '123K', '2099-01-01', t, case when b then 'blocked' when t = 'red' then 'pending' else 'active' end, case when b then 'by_admin' end, o, d, g
  from unnest($1::bigint[], $3::bigint[], $4::text[], $5::text[], $6::boolean[], $7::timestamptz[], $8::date[], $9::timestamptz[]) x(i, s, h, t, b, o, d, g)`.replace('$2 + i', `${L0} + i`).replace(/\$([3-9])/g, (_, n) => `$${n - 1}`), people.map(p => [p.id, p.sponsor || null, p.pan, p.type, !!p.blocked, ts(p.orange), p.orange ? addDays(p.orange, 29) : null, ts(p.green)]));
const periods = new Map<string, number>(); async function period(kind: 'week' | 'month', day: string) { const { from, to } = periodOf(kind, india(day), 7), k = kind + from; if (!periods.has(k)) periods.set(k, (await q('insert into periods (kind, starts_on, ends_on) values ($1, $2, $3) returning id', [kind, from, to]))[0].id); return periods.get(k)!; }
const events = people.filter(p => p.green && (india(p.green) > old || p.orange)).sort((a, b) => at(a.green!) - at(b.green!) || a.id - b.id), rowsE: unknown[][] = []; for (const p of events) rowsE.push([p.id, await period('week', p.green!), ts(p.green)]);
await bulk(`insert into team_events (event_key, kind, place_id, member_id, period_id, period_kind, happened_at) select 'green:' || i, 'green', i, i, p, 'week', t from unnest($1::bigint[], $2::bigint[], $3::timestamptz[]) x(i, p, t)`, rowsE);
await bulk(`insert into orders (id, order_no, kind, member_id, purpose, price_type, status, items_paise, dp_value_paise, ship_to, paid_at, created_at) overriding system value select i, 'T' || i, 'member', m, 'repurchase', 'DP', 'confirmed', a, d, '{}', t, t from unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::bigint[], $5::timestamptz[]) x(i, m, a, d, t)`, buys.map((b, i) => [i + 1, b.who, b.paid, b.dp, ts(b.day)]));
const rowsB: unknown[][] = []; for (const [i, b] of buys.entries()) rowsB.push([i + 1, b.who, b.dp, await period('month', b.day), ts(b.day)]); await bulk(`insert into team_events (event_key, kind, place_id, member_id, order_id, dp_paise, period_id, period_kind, happened_at) select 'repurchase:' || i, 'repurchase', m, m, i, d, p, 'month', t from unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::bigint[], $5::timestamptz[]) x(i, m, d, p, t)`, rowsB);
const kyc = (ids: number[]) => bulk(`insert into kyc_requests (member_id, status, aadhaar_encrypted, aadhaar_last4, bank_holder, bank_name, bank_account_encrypted, bank_account_last4, bank_account_hash, ifsc, pan_file_id, aadhaar_front_file_id, aadhaar_back_file_id, passbook_file_id, nominee_name, nominee_relation, reviewed_by, reviewed_at) select i, 'approved', 'x', '1111', 'Test', 'Bank', 'x', '2222', 'x', 'SBIN0001234', f.id, f.id, f.id, f.id, 'Asha', 'mother', (select min(id) from admins), now() from unnest($1::bigint[]) i, (select min(id) id from files) f`, ids.map(i => [i]));
await q(`insert into files (storage_key, purpose, is_private, mime_type, size_bytes) values ('tree-test', 'kyc', true, 'image/jpeg', 10)`); await kyc(people.filter(p => p.kyc).map(p => p.id)); for (const t of ['tree_places', 'logins', 'members', 'orders']) await q(`select setval(pg_get_serial_sequence('${t}', 'id'), (select max(id) from ${t}))`);
await checks(true); await q('analyze');
const admins: number[] = []; for (let i = 0; i < 2; i++) { const mail = `tree-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]); admins.push((await q(`insert into admins (login_id, full_name, email, mobile) values ($1, 'Payer', $2, $2) returning id`, [l.id, mail]))[0].id); }
say('saved in the test database');

// ----- The second calculation: every new Green walks up the tree and is counted at each person above -----
type State = { l: number; r: number; pairs: number; tail: boolean; gl: number; gr: number; nano: boolean; feeTaken: boolean; bonus: boolean; ml: number; mr: number; held: number; paid: number; lost: number; flushed: number; sponsor: number; kyc: boolean; repeat: number };
const st: State[] = all.map(p => ({ l: 0, r: 0, pairs: 0, tail: false, gl: 0, gr: 0, nano: false, feeTaken: false, bonus: false, ml: 0, mr: 0, held: 0, paid: 0, lost: 0, flushed: 0, sponsor: 0, kyc: !!p.kyc, repeat: 0 }));
const up = (id: number, f: (above: number, side: Side) => void) => { for (let p = all[id]!; p.up; p = all[p.up]!) f(p.up, p.side!); };
const isGreenBy = (p: P, day: string) => p.type === 'green' && india(p.green!) <= day, deadline = (p: P) => p.orange ? addDays(p.orange, 29) : null;
const levelOf = (pairs: number) => { let i = 0; while (i < 10 && pairs >= LEVELS[i + 1]![1]) i++; return i; };
for (const p of people) if (p.green && !(india(p.green) > old || p.orange)) up(p.id, (a, s) => { if (s === 'L') st[a]!.gl++; else st[a]!.gr++; });   // Greens from before: known, already used
type Line = { m: number; kind: string; amount: number };
const byWeek = new Map<string, P[]>(); for (const e of events) { const k = periodOf('week', india(e.green!), 7).to; if (!byWeek.has(k)) byWeek.set(k, []); byWeek.get(k)!.push(e); }
const crossed: { m: number; level: number; month: string }[] = [], bonusPaid = new Set<string>();
function simpleWeek(to: string) {
  const isNew = to >= periodOf('week', changeOn, 7).to && periodOf('week', to, 7).from >= changeOn, each = isNew ? 1200 * RS : 1000 * RS, limit = (isNew ? 200000 : 130000) * RS;
  const joined = byWeek.get(to) ?? [], fresh = new Map<number, [number, number]>(), lines: Line[] = [], wasNano = new Set<number>(), lateBefore = new Map<number, [number, number]>();
  const late = new Set(joined.filter(p => p.orange && india(p.green!) > deadline(p)!).map(p => p.id)), rank = new Map(joined.map((p, i) => [p.id, i]));
  for (const [i, p] of joined.entries()) { up(p.id, (a, s) => { const f = fresh.get(a) ?? [0, 0], k = s === 'L' ? 0 : 1; f[k]!++; fresh.set(a, f); if (late.has(a) && i < rank.get(a)!) { const b = lateBefore.get(a) ?? [0, 0]; b[k]!++; lateBefore.set(a, b); } }); if (p.sponsor) lines.push({ m: p.sponsor, kind: 'sponsor', amount: 500 * RS }); }
  const rows_ = new Map<number, unknown[]>();
  for (const p of people) {
    const s = st[p.id]!, f = fresh.get(p.id) ?? [0, 0], had = [s.l, s.r], green = isGreenBy(p, to); s.l += f[0]; s.r += f[1]; s.gl += f[0]; s.gr += f[1]; let flush = 0;
    if (!green && p.orange && deadline(p)! <= to) flush = Math.min(s.l, s.r); else if (late.has(p.id)) { const b = lateBefore.get(p.id) ?? [0, 0]; flush = Math.min(had[0]! + b[0], had[1]! + b[1]); }
    s.l -= flush; s.r -= flush; s.flushed += flush; if (green && s.l >= 1 && s.r >= 1 && s.l + s.r >= 3) s.tail = true;
    const n = green && s.tail ? Math.min(s.l, s.r) : 0, before = levelOf(s.pairs); s.l -= n; s.r -= n; s.pairs += n; const pay = Math.min(n * each, limit); s.paid += pay; s.lost += n * each - pay; if (pay) lines.push({ m: p.id, kind: 'pair', amount: pay });
    for (let l = before + 1; l <= levelOf(s.pairs); l++) crossed.push({ m: p.id, level: l, month: to.slice(0, 7) });
    if (green && Math.min(s.gl, s.gr) >= 10 && !s.nano) wasNano.add(p.id);
    if (f[0] || f[1] || flush || n) rows_.set(p.id, [had[0], had[1], f[0], f[1], flush, n, s.l, s.r, pay, s.pairs, levelOf(s.pairs) + 1, s.tail]);
  }
  return { lines, rows: rows_, after: () => { for (const id of wasNano) st[id]!.nano = true; } };
}
function simpleMonth(from: string, to: string) {
  const mine = buys.filter(b => b.day >= from && b.day <= to), own = new Map<number, number>(), team = new Map<number, [number, number]>(), nano = new Map<number, [number, number]>(), lines: Line[] = [], rows_ = new Map<number, unknown[]>();
  for (const b of mine) { own.set(b.who, (own.get(b.who) ?? 0) + b.paid); up(b.who, (a, s) => { const t = team.get(a) ?? [0, 0]; t[s === 'L' ? 0 : 1] += b.dp; team.set(a, t); }); }
  for (const p of people) if (st[p.id]!.nano) up(p.id, (a, s) => { const t = nano.get(a) ?? [0, 0]; t[s === 'L' ? 0 : 1]++; nano.set(a, t); });
  for (const [id, t] of team) { const s = st[id]!, p = all[id]!, L = s.ml + t[0], R = s.mr + t[1], least = Math.min(L, R), lv = LEVELS[levelOf(s.pairs)]!, need = isGreenBy(p, to) ? 2000 * RS : 1000 * RS, full = Math.floor(least * lv[2] / 10000), pay = (own.get(id) ?? 0) >= need ? full : 0; s.ml = L - least; s.mr = R - least; if (pay) { lines.push({ m: id, kind: 'repurchase', amount: pay }); s.repeat += pay; } rows_.set(id, [t[0], t[1], least, L - least, R - least, lv[2], pay, full - pay]); }
  for (const [id, t] of nano) if (Math.min(...t) >= 10 && isGreenBy(all[id]!, to) && !st[id]!.bonus) { st[id]!.bonus = true; lines.push({ m: id, kind: 'nano_bonus', amount: 10000 * RS }); }
  for (const c of crossed) if (c.month === to.slice(0, 7) && !bonusPaid.has(`${c.m}:${c.level}`)) { bonusPaid.add(`${c.m}:${c.level}`); lines.push({ m: c.m, kind: 'level_bonus', amount: c.level * 1000 * RS }); }
  return { lines, rows: rows_, after: () => {} };
}
/** 2% TDS, ₹500 once for the nano card, and money without KYC waits for the next weekly list. */
function simplePayout(lines: Line[], isWeek: boolean) {
  const sum = new Map<number, number>(), out = new Map<number, unknown[]>(); for (const l of lines) sum.set(l.m, (sum.get(l.m) ?? 0) + l.amount);
  const who = new Set(sum.keys()); if (isWeek) for (const p of people) if (st[p.id]!.held && st[p.id]!.kyc && !p.blocked) who.add(p.id);
  for (const id of who) { const s = st[id]!, earned = sum.get(id) ?? 0, ready = s.kyc && !all[id]!.blocked, waited = ready && isWeek ? s.held : 0, total = earned + waited, tds = ready ? Math.floor(total * 200 / 10000) : 0, card = ready && s.nano && !s.feeTaken && total - tds > 500 * RS ? 500 * RS : 0; if (card) s.feeTaken = true; if (ready) s.held -= waited; else s.held += earned; out.set(id, [earned, waited, tds, card, ready ? 'ready' : 'held']); }
  return out;
}

// ----- Every week and month, one by one -----
const midnight = (day: string) => new Date(Date.parse(`${day}T00:11:00+05:30`)); let runs = 0, compared = 0, rejected = false, slowest = 0, kycDone = false;
for (;;) {
  const a = performance.now(); let r = await prepareIncome(midnight(lastDay)); if (!r) break; slowest = Math.max(slowest, performance.now() - a);
  const isWeek = r.kind === 'week';
  if (isWeek && r.from === W(1, 0) && !rejected) {                                // an admin rejects the list with the 1,000 pairs: the same list must come again
    rejected = true; const list = async (run: number) => (await q(`select count(*)::int n, sum(amount_paise)::bigint s, md5(string_agg(income_key || ':' || amount_paise, ',' order by income_key)) h from incomes where run_id = $1`, [run]))[0], before = await list(r.runId);
    await q(`update payout_runs set status = 'rejected', reject_reason = 'Please check' where id = $1`, [r.runId]); r = (await prepareIncome(midnight(lastDay)))!; same('the same list after a rejection', await list(r.runId), before);
  }
  const mine = isWeek ? simpleWeek(r.to) : simpleMonth(r.from, r.to), pay = simplePayout(mine.lines, isWeek), got = new Map<number, unknown[]>();
  if (isWeek) for (const w of await q({ text: 'select member_id, left_brought, right_brought, left_new, right_new, flushed_pairs, pairs, left_carry, right_carry, paid_paise, total_pairs, level_no, tail_completed from weekly_results where run_id = $1', rowMode: 'array' } as any, [r.runId])) got.set(w[0], w.slice(1));
  else for (const w of await q({ text: 'select member_id, left_new_paise, right_new_paise, matched_paise, left_carry_paise, right_carry_paise, commission_bp, commission_paise, missed_paise from monthly_results where run_id = $1', rowMode: 'array' } as any, [r.runId])) got.set(w[0], w.slice(1));
  for (const [id, want] of mine.rows) same(`member ${id}, ${r.kind} ${r.from}`, got.get(id), want);
  for (const [id, g] of got) if (!mine.rows.has(id) && (g as any[]).slice(0, 6).some(Boolean) && !isWeek) same(`member ${id}, ${r.kind} ${r.from}: a row too many`, g, null);
  const key = (l: { m: number; kind: string; amount: number }) => `${l.m}:${l.kind}:${l.amount}`; const inc = (await q('select member_id m, kind, amount_paise amount from incomes where run_id = $1 and not is_void', [r.runId])).map(key).sort(), wantInc = mine.lines.map(key).sort();
  if (JSON.stringify(inc) === JSON.stringify(wantInc)) good += inc.length; else { const g = new Set(inc), w = new Set(wantInc); same(`incomes, ${r.kind} ${r.from}`, { count: inc.length, extra: inc.filter(x => !w.has(x)).slice(0, 5) }, { count: wantInc.length, missing: wantInc.filter(x => !g.has(x)).slice(0, 5) }); }
  const pays = await q({ text: 'select member_id, earned_paise, held_before_paise, tds_paise, nano_fee_paise, status from payouts where run_id = $1', rowMode: 'array' } as any, [r.runId]); same(`number of payouts, ${r.kind} ${r.from}`, pays.length, pay.size); for (const p of pays) same(`payout of member ${p[0]}, ${r.kind} ${r.from}`, p.slice(1), pay.get(p[0]));
  mine.after(); compared += mine.rows.size; runs++;
  await q(`update payout_runs set status = 'approved', checked_by = $2, checked_at = now(), approved_by = $3, approved_at = now() where id = $1 and status = 'prepared'`, [r.runId, ...admins]);
  if (isWeek && r.from === W(4, 0) && !kycDone) { kycDone = true; await kyc([noKyc.id]); st[noKyc.id]!.kyc = true; }
  if (runs % 10 === 0) say(`${runs} weeks and months done, wrong so far: ${bad.length}`);
}
say(`${runs} weeks and months, ${inr(compared)} results of members compared, slowest calculation ${(slowest / 1000).toFixed(1)} s`);
const now = await q('select id, total_pairs p, level_no l, tail_completed_at is not null t, nano_achieved_at is not null n, nano_fee_taken_at is not null f from members order by id'); for (const m of now) { const s = st[m.id]!; same(`member ${m.id} at the end`, [m.p, m.l, m.t, m.n, m.f], [s.pairs, levelOf(s.pairs) + 1, s.tail, s.nano, s.feeTaken]); }
const [book] = await q('select coalesce(sum(amount_paise), 0)::bigint s from ledger_entries'); same('the money book is balanced', book.s, 0);

// ----- The written conditions -----
const table: Record<string, string[]> = {};
for (const c of cases) {
  const [r] = await q(`select m.total_pairs p, l.name level, coalesce(c.left_greens, 0)::int cl, coalesce(c.right_greens, 0)::int cr, coalesce(w.paid, 0)::bigint paid, coalesce(w.lost, 0)::bigint lost, coalesce(w.flushed, 0)::bigint flushed, coalesce((select sum(amount_paise) from incomes where member_id = m.id and kind = 'sponsor' and not is_void), 0)::bigint sponsor
    from members m join plan_levels l on l.plan_version_id = 2 and l.level_no = m.level_no left join member_carry c on c.member_id = m.id left join lateral (select sum(paid_paise) paid, sum(lost_paise) lost, sum(flushed_pairs) flushed from weekly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null where member_id = m.id) w on true where m.id = $1`, [c.who.id]);
  const n = bad.length; same(c.name, { pairs: r.p, paid: r.paid / RS, lost: r.lost / RS, level: r.level, left: r.cl, right: r.cr, flushed: r.flushed }, { pairs: c.want.pairs, paid: c.want.paid, lost: c.want.lost, level: c.want.level, left: c.want.left, right: c.want.right, flushed: c.want.flushed ?? 0 }); if (c.want.sponsor !== undefined) same(`${c.name}: sponsor income`, r.sponsor / RS, c.want.sponsor);
  (table[c.group] ??= []).push(`| ${c.name} | ${inr(r.p)} | ₹${inr(r.paid / RS)} | ₹${inr(r.lost / RS)} | ${r.level} | ${inr(r.cl)} left, ${inr(r.cr)} right | ${bad.length === n ? 'Right' : 'WRONG'} |`);
}
same('nano card: 10 and 10, Green after the limit, nobody joins later', (await q('select nano_achieved_at is not null a from members where id = $1', [lateNano.id]))[0].a, true);
for (const [g, rows_] of Object.entries(table)) console.log(`\n### ${g}\n\n| Condition | Pairs | Paid | Not paid | Level | Waiting | Test |\n|---|---|---|---|---|---|---|\n${rows_.join('\n')}`);
console.log('\n### All levels, one member\n\n| Pairs | Level | Commission on ₹1,00,000 | Percent |\n|---|---|---|---|');
for (const [i, l] of LEVELS.entries()) { const [m] = await q(`select w.commission_paise c, w.level_no l, w.commission_bp bp from monthly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null join periods p on p.id = r.period_id where w.member_id = $1 and p.starts_on = $2`, [climber.id, months[i]]); same(`commission of level ${l[0]}`, [m?.l, m?.bp, m?.c], [i + 1, l[2], 100000 * RS * l[2] / 10000]); console.log(`| ${inr(l[1])}${LEVELS[i + 1] ? ` to ${inr(LEVELS[i + 1]![1] - 1)}` : ' and more'} | ${l[0]} | ₹${inr(m.c / RS)} | ${m.bp / 100}% |`); }
for (const s of steps) { const [w] = await q(`select w.total_pairs t, w.level_no l from weekly_results w join payout_runs r on r.id = w.run_id and r.applied_at is not null join periods p on p.id = r.period_id and p.kind = 'week' where w.member_id = $1 and $2::date between p.starts_on and p.ends_on`, [climber.id, s.week]); same(`level at ${s.total} pairs`, [w?.t, w?.l], [s.total, levelOf(s.total) + 1]); }
const line7 = await q(`select o.earned_paise e, o.tds_paise t, o.nano_fee_paise n, o.net_paise net, o.same_pan sp from payouts o join payout_runs r on r.id = o.run_id and r.applied_at is not null join periods p on p.id = r.period_id and p.starts_on = $2 and p.kind = 'week' where o.member_id = any($1) order by 1`, [seven.map(p => p.id), W(1, 0)]); console.log(`\n7 accounts of one person, one week: ${line7.length} payouts, earned ₹${inr(line7.reduce((s, x) => s + x.e, 0) / RS)} together, same PAN shown: ${line7[0]?.sp}`);
const wait = await q(`select p.starts_on::text f, o.earned_paise / 100 e, o.held_before_paise / 100 h, o.tds_paise / 100 t, o.nano_fee_paise / 100 n, o.net_paise / 100 net, o.status s from payouts o join payout_runs r on r.id = o.run_id and r.applied_at is not null join periods p on p.id = r.period_id where o.member_id = any($1) order by o.member_id, r.id`, [[noKyc.id, blocked.id]]); console.log('\nNo KYC until week 4, and the blocked member:'); console.table(wait);
console.log('\nThe whole company, by kind of income:'); console.table(await q(`select kind, count(*)::int payments, (sum(amount_paise) / 100)::bigint rupees from incomes where not is_void group by 1 order by 1`));
say('the written conditions are checked');

// ----- The screens: tree, team list and counts -----
await countTeams(true); const below = all.map(() => [0, 0, 0, 0] as [number, number, number, number]); for (const p of people) up(p.id, (a, s) => { const b = below[a]!, k = s === 'L' ? 0 : 1; b[k]++; if (p.type === 'green') b[k + 2]!++; });
const counts = new Map((await q({ text: 'select place_id, left_members, right_members, left_greens, right_greens from team_counts', rowMode: 'array' } as any)).map((c: any) => [c[0], c.slice(1)])); for (const p of people) same(`team count of member ${p.id}`, counts.get(p.id) ?? [0, 0, 0, 0], below[p.id]);
const login = async (p: P) => { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [L0 + p.id, token]); b.cookies.set('almighty_session', token); return b; };
for (const name of ['1,000 left and 1,000 right', '1,000 and 1,000 in two long lines (1,000 deep)']) { const c = cases.find(x => x.name === name)!, b = await login(c.who), h = ok(await b.get('/api/member/home')).home, [w] = ok(await b.get('/api/member/earnings?kind=pair')).list; same(`Home: ${name}`, [h.level.name, h.level.pairs, h.level.next.pairsLeft], [E, 1000, 1500]); console.log(`\nHome after "${name}": ${h.level.name}, ${h.level.pairs} pairs, ${h.level.next.pairsLeft} to ${h.level.next.name}\nMy earnings says: ${w.words}`); const t = performance.now(); const tree = ok(await b.get('/api/member/tree')); same(`tree page: ${name}`, [tree.person.left, tree.person.right], [{ members: 1000, greens: 1000 }, { members: 1000, greens: 1000 }]); console.log(`Tree page: ${(performance.now() - t).toFixed(0)} ms`); }
// 1,000 more people take the nearest empty place on the left of a new member, one by one: the tree must fill level by level
{ let no = 0; const join = async (top: number, side: Side) => { no++; const [n] = await q('select parent, on_side from nearest_empty_place($1, $2)', [top, side]), [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', $1, 'x') returning id`, [`auto${no}`]), [t] = await q('insert into tree_places (parent_id, side) values ($1, $2) returning id, depth', [n.parent, n.on_side]);
    await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, orange_at, upgrade_deadline) values ($1, $2, 1, $3, 'Auto', '1990-01-01', $4, $5, 'x', '123K', '2099-01-01', 'orange', 'active', now(), '2099-01-01')`, [`ALM${8000000 + no}`, l.id, t.id, String(8000000000 + no), `AUTO${no}`]); return t as { id: number; depth: number }; };
  const top = await join(1, 'L'), a = performance.now(), levels: number[] = []; for (let i = 0; i < 1000; i++) { const t = await join(top.id, 'L'), k = t.depth - top.depth - 1; levels[k] = (levels[k] ?? 0) + 1; }
  same('1,000 automatic places fill level by level', levels, [1, 2, 4, 8, 16, 32, 64, 128, 256, 489]); console.log(`Automatic places: ${levels.join(', ')} people on each level, ${((performance.now() - a) / 1000).toFixed(1)} ms for each joining`); }
say('the screens are checked');

console.log(`\n${inr(good)} checks right, ${inr(bad.length)} wrong`); if (bad.length) console.log(bad.slice(0, 15).join('\n'));
await db.end(); await pool.end(); process.exit(bad.length ? 1 : 0);
