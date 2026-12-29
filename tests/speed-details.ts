// Speed of the "Income details" report and of the money part of the dashboard: 2 lakh members, 15 lakh incomes in 13 weeks,
// and the orders of load.mjs (made-up data, test database). First: node --env-file=.env db/tests/load.mjs 200000
// Then: npm run test:details-speed -- --no-build
import { randomUUID } from 'node:crypto';
import { Browser, db, ok } from './client.ts';
import { pool } from '../src/server/db.ts';
import { measure } from './measure.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, API = process.env.API!, R = '/api/admin/reports/income-details', EACH = 120_000;
const once = async <T>(name: string, limit: number, work: () => Promise<T>): Promise<T> => { const a = performance.now(), r = await work(), ms = performance.now() - a; if (ms > limit) process.exitCode = 1; console.log(`${ms <= limit ? 'ok  ' : 'LOOK'} ${name.padEnd(52)} ${ms.toFixed(0)} ms | limit ${limit} ms`); return r; };
const [{ n }] = await q('select max(id)::int n from members'), [{ d }] = await q(`select (date_trunc('week', now() at time zone 'Asia/Kolkata')::date - 91)::text d`), people: number[] = [];
for (let i = 0; i < 3; i++) { const mail = `${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]); const [a] = await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed Owner', $2, $2, true) returning id`, [l.id, mail]); people.push(a.id); if (i === 2) people.push(l.id); }
await q('update orders set paid_at = created_at where paid_at is not null'); await q(`insert into periods (kind, starts_on, ends_on) select 'week', $1::date + 7 * g, $1::date + 7 * g + 6 from generate_series(0, 12) g on conflict do nothing`, [d]);
const runs = (await q(`insert into payout_runs (period_id, plan_version_id) select id, 1 from periods where kind = 'week' and starts_on >= $1 and starts_on < $1::date + 91 order by starts_on returning id`, [d])).map(r => r.id as number);
await Promise.all(runs.map(run => q(`insert into incomes (run_id, member_id, kind, income_key, amount_paise, reason) select $1, 1 + (g * 37::bigint + $1) % $2, case when g % 3 = 0 then 'pair' else 'sponsor' end, 'speed:' || $1::bigint || ':' || g, 50000, case when g % 3 = 0 then '{"pairs":1}'::jsonb else jsonb_build_object('memberId', 1 + g * 91::bigint % $2) end from generate_series(1, $3::int) g`, [run, n, EACH])));
await q(`update payout_runs r set status = 'approved', checked_by = $2, checked_at = now(), approved_by = $3, approved_at = p.ends_on + interval '2 days', summary = jsonb_build_object('members', $4::int, 'earnedPaise', $4::bigint * 50000, 'tdsPaise', 0, 'nanoFeePaise', 0, 'byKind', jsonb_build_object('pair', $4::bigint / 3 * 50000, 'sponsor', ($4::bigint - $4::bigint / 3) * 50000)) from periods p where p.id = r.period_id and r.id = any($1)`, [runs, people[0], people[1], EACH]);
await q('vacuum analyze incomes'); await q('vacuum analyze orders');
const boss = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [people[3], token]); boss.cookies.set('almighty_session', token);
const [{ to, from, code }] = await q(`select ($1::date + 90)::text "to", $1::text "from", (select member_code from members where id = (select member_id from incomes where run_id = $2 order by id limit 1)) code`, [d, runs[5]]), range = `from=${from}&to=${to}`;

const [{ o, i }] = await q('select (select count(*)::int from orders where paid_at is not null) o, (select count(*)::int from incomes) i'); console.log(`${n} members, ${i} incomes, ${o} paid orders`);
await once('dashboard with 12 months of money, counted again', 1000, async () => ok(await boss.get('/api/admin/dashboard')));
const first = await once('income details, first page with total', 1000, async () => ok(await boss.get(`${R}?${range}`)));
await once('income details, a page in the middle', 1000, async () => ok(await boss.get(`${R}?${range}&after=${runs[6]}_${(await q('select max(id) m from incomes where run_id = $1', [runs[6]]))[0].m - 5000}`)));
await once('income details of one member', 1000, async () => ok(await boss.get(`${R}?${range}&member=${code}`)));
await once('income details, one kind that nobody has', 1000, async () => ok(await boss.get(`${R}?${range}&income=nano_bonus`)));
await once('income details, last page', 1000, async () => ok(await boss.get(`${R}?${range}&after=${runs.at(-1)}_${(await q('select max(id) m from incomes'))[0].m - 10}`)));
if (first.totals.amountPaise !== runs.length * EACH * 50000) throw Error('wrong total');
await measure('10 admins open income details together', 1000, 10, 2, () => boss.get(`${R}?${range}&after=${encodeURIComponent(first.next)}`));
const day = (k: number) => q(`select ($1::date + $2::int)::text d`, [from, k]).then(x => x[0].d); const week = `from=${await day(7)}&to=${await day(13)}`;
await once('download of one full week (1.2 lakh lines)', 30_000, async () => { const r = await fetch(`${API}${R}?${week}&format=csv`, { headers: { cookie: `almighty_session=${token}` } }), lines = (await r.text()).trim().split('\n').length; if (lines !== EACH + 1) throw Error(`${lines} lines`); });
await db.end(); await pool.end();
