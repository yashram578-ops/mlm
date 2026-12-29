// Speed of the income calculation and its APIs with 10 lakh members. First: npm run test:load. Then: npm run test:income-speed -- --no-build
// One week with 50,000 new Greens, and one month with 10 lakh purchases. Everything here is made-up data in the test database.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { countTeams } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { periodOf } from '../src/server/periods.ts';
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, T0 = performance.now();
const timed = async <T>(name: string, work: () => Promise<T>): Promise<T> => { const a = performance.now(), r = await work(); console.log(`     ${name.padEnd(48)} ${((performance.now() - a) / 1000).toFixed(1)} s`); return r; };
const N = (await q('select max(id) n from members'))[0].n as number, today = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d as string;
if (!(await q('select 1 from member_carry limit 1')).length) await timed('made-up week and month', async () => {
  for (const t of ['payouts', 'incomes', 'payout_runs', 'periods']) await q(`delete from ${t}`);              // the rows that db/tests/load.mjs made
  const [p] = await q(`insert into plan_versions (effective_from, green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, week_closes_on, red_valid_days, orange_upgrade_days, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, max_accounts_per_pan, max_accounts_per_mobile, tds_bp)
    select '2020-01-02', green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, 7, 15, 30, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, 7, 7, 200 from plan_versions where status = 'active' order by effective_from desc limit 1 returning id`);
  await q(`insert into plan_levels select $1, level_no, name, min_pairs, coalesce(commission_bp, 300), 100000, 100000 from plan_levels where plan_version_id = 1`, [p.id]); await q(`update plan_versions set status = 'active' where id = $1`, [p.id]);
  const w = periodOf('week', today, 7), m = periodOf('month', today, 7), [wk] = await q(`insert into periods (kind, starts_on, ends_on) values ('week', $1, $2) returning id`, [w.from, w.to]), [mo] = await q(`insert into periods (kind, starts_on, ends_on) values ('month', $1, $2) returning id`, [m.from, m.to]);
  await q('alter table team_events disable trigger user');
  await q(`insert into team_events (event_key, kind, place_id, member_id, period_id, period_kind) select 'green:' || id, 'green', place_id, id, $1, 'week' from (select id, place_id from members where type = 'green' and id > 1 order by md5(id::text) limit 50000) x`, [wk.id]);
  await q(`insert into team_events (event_key, kind, place_id, member_id, order_id, dp_paise, period_id, period_kind) select 'repurchase:' || o.id, 'repurchase', m.place_id, m.id, o.id, o.dp_value_paise, $1, 'month' from orders o join members m on m.id = o.member_id`, [mo.id]);
  await q('alter table team_events enable trigger user');
  await q('insert into member_carry (member_id, left_greens, left_paise) select id, id % 3, (id % 5) * 1000 from members'); await q('vacuum analyze team_events'); await q('vacuum analyze member_carry'); await q('analyze periods');
});
else throw Error('The money book can never be emptied. Make new data first: npm run test:load');
// More than one leader and many normal members, each with their own login.
const ids = await q(`(select m.id, m.login_id from team_counts c join members m on m.place_id = c.place_id where m.type = 'green' order by c.left_members + c.right_members desc limit 20) union all (select id, login_id from members where type <> 'red' order by md5(id::text || 'x') limit 180)`);
const people = await Promise.all(ids.map(async m => { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [m.login_id, token]); b.cookies.set('almighty_session', token); return b; })), one = () => people[Math.floor(Math.random() * people.length)]!;
const admins = await Promise.all([0, 1].map(async () => { const mail = `speed-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]); return (await q(`insert into admins (login_id, full_name, email, mobile) values ($1, 'Speed', $2, $2) returning id`, [l.id, mail]))[0].id as number; }));
const later = new Date(Date.now() + 40 * 86_400_000);
const approve = (run: number) => q(`update payout_runs set status = 'approved', checked_by = $2, approved_by = $3, checked_at = now(), approved_at = now() where id = $1`, [run, ...admins]);

await timed('count the teams, with this month\'s purchases', () => countTeams(false)); console.log(await countTeams(false));
const works: [string, number, () => Promise<any>][] = [['Home', 300, () => one().get('/api/member/home')], ['My earnings, one month', 300, () => one().get(`/api/member/earnings?month=${today.slice(0, 7)}`)],
  ['Every pair week', 500, () => one().get('/api/member/earnings?kind=pair')], ['Every repurchase month', 500, () => one().get('/api/member/earnings?kind=repurchase')], ['Every sponsor income', 500, () => one().get('/api/member/earnings?kind=sponsor')]];
// People keep using the website while the calculation runs.
const busy = async (name: string, work: () => Promise<any>) => { let running = true; const w = work().finally(() => { running = false; }), t: number[] = []; let bad = 0; await Promise.all(Array.from({ length: 20 }, async () => { while (running) { const a = performance.now(), r = await one().get('/api/member/home'); t.push(performance.now() - a); if (r.status !== 200) bad++; } })); t.sort((a, b) => a - b); console.log(`     Home during "${name}": 95% under ${t[Math.floor(t.length * .95)]!.toFixed(0)} ms, worst ${t.at(-1)!.toFixed(0)}, errors ${bad} of ${t.length}`); return w; };
/** The calculation runs in its own program, the same as the real worker. */
const worker = (now: Date) => new Promise<{ run?: { runId: number; kind: string }; memory: number }>((done, fail) => {
  const p = spawn(process.execPath, ['--input-type=module', '-e', `import { prepareIncome } from './src/server/income.ts'; import { pool } from './src/server/db.ts'; const run = await prepareIncome(new Date(${now.getTime()})); console.log(JSON.stringify({ run, memory: Math.round(process.resourceUsage().maxRSS / 1000) })); await pool.end();`], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = ''; p.stdout.on('data', d => { out += d; }); p.on('close', code => code ? fail(Error('the calculation stopped')) : done(JSON.parse(out)));
});
for (let kind = ''; kind !== 'month';) {
  const { run: r, memory } = await timed('save the approved one, and prepare the next', () => busy('the calculation', () => worker(later))); if (!r) throw Error('nothing was prepared');
  const [c] = await q(`select (select count(*)::int from weekly_results where run_id = $1) + (select count(*)::int from monthly_results where run_id = $1) results, count(*)::int incomes, (sum(amount_paise) / 100)::bigint rupees, (select count(*)::int from payouts where run_id = $1) payouts from incomes where run_id = $1`, [r.runId]); console.log(`     that was a ${r.kind}: ${JSON.stringify(c)}, memory ${memory} MB`);
  await approve(r.runId); kind = r.kind;
}
await timed('save the approved month', () => worker(new Date()));
await q('vacuum analyze incomes'); await q('vacuum analyze weekly_results'); await q('vacuum analyze monthly_results'); await q('vacuum analyze members'); await q('vacuum analyze payouts'); await q('vacuum analyze ledger_entries');
ok(await one().get('/api/member/home'));
for (const [name, limit, work] of works) await measure(name, limit, 50, 2, work);
console.log(`finished: ${((performance.now() - T0) / 1000).toFixed(0)} s`); await db.end(); await pool.end();
