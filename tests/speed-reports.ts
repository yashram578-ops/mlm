// Speed of the content, ticket, message, dashboard and report APIs with 10 lakh members and 10 lakh orders (made-up data, test database).
// First: npm run test:load. Then: npm run test:report-speed -- --no-build. The first time it also makes the sample data, which takes longer.
import { randomUUID } from 'node:crypto';
import { pool } from '../src/server/db.ts';
import { makeMessages } from '../src/server/messages.ts';
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';
import { shopData } from './speed-data.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, API = process.env.API!, T0 = performance.now(), say = (t: string) => console.log(`${t}: ${((performance.now() - T0) / 1000).toFixed(0)} s`);
const once = async <T>(name: string, limit: number, work: () => Promise<T>): Promise<T> => { const a = performance.now(), r = await work(), ms = performance.now() - a; console.log(`${ms <= limit ? 'ok  ' : 'LOOK'} ${name.padEnd(52)} ${ms.toFixed(0)} ms | limit ${limit} ms`); return r; };
await shopData(q, { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' });
if (!(await q('select 1 from tickets limit 1')).length) {
  // A year as in real life: people join, buy and are paid on many different days.
  await Promise.all([q('update orders set paid_at = created_at'), q(`update members set joined_at = now() - (1000000 - id) * interval '25 seconds'`)]);
  await Promise.all([q('update payments p set confirmed_at = o.created_at from orders o where o.id = p.order_id'), q(`insert into tickets (member_id, section_id, subject, status) select 1 + g::bigint * 7919 % 1000000, 1 + g % 5, 'Question ' || g, case when g % 100 = 0 then 'open' else 'closed' end from generate_series(1, 200000) g`),
    q(`insert into notifications (login_id, template, data) select 1 + g::bigint * 7919 % 1000000, 'payout_paid', '{"amount":50000}' from generate_series(1, 2000000) g`)]);
  await q(`insert into ticket_messages (ticket_id, message) select id, 'Where is my order?' from tickets`);
}
if (!(await q(`select 1 from payout_runs where status = 'approved' limit 1`)).length) {
  // 13 weeks with 20,000 people each. Saved amounts can never be changed, so these are new lists.
  await q(`insert into periods (kind, starts_on, ends_on) select 'week', date '2026-09-28' + 7 * g, date '2026-10-04' + 7 * g from generate_series(0, 12) g`); await q(`insert into payout_runs (period_id, plan_version_id) select id, 1 from periods where starts_on < '2027-01-01'`);
  await q(`insert into payouts (run_id, member_id, earned_paise, tds_paise, status, hold_reason) select r.id, 1 + (g * 37 + r.id) % 1000000, 50000, 1000, 'held', 'kyc' from payout_runs r join periods p on p.id = r.period_id and p.starts_on < '2027-01-01', generate_series(1, 20000) g`);
  await q(`insert into logins (kind, login_name, password_hash) select 'admin', 'report' || g, 'x' from generate_series(1, 2) g`); await q(`insert into admins (login_id, full_name, email, mobile) select id, login_name, login_name, login_name from logins where login_name like 'report_'`); const [a, b] = (await q(`select id from admins where email like 'report_' order by id`)).map(x => x.id);
  await q(`update payout_runs r set status = 'approved', checked_by = $1, checked_at = now(), approved_by = $2, approved_at = now(), summary = jsonb_build_object('members', x.n, 'earnedPaise', x.e, 'tdsPaise', x.t, 'nanoFeePaise', 0, 'toPayPaise', 0, 'waitForKycPaise', x.e, 'lostPaise', 0, 'byKind', jsonb_build_object('pair', x.e)) from (select run_id, count(*) n, sum(earned_paise) e, sum(tds_paise) t from payouts where tds_paise > 0 group by run_id) x where x.run_id = r.id`, [a, b]);
  await q('vacuum analyze'); say('sample data');
}
await q('delete from request_counts');
const login = async (loginId: number) => { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; };
const mail = `${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]); await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed Owner', $2, $2, true)`, [l.id, mail]); const boss = await login(l.id);
const members = await Promise.all((await q('select login_id from members where id in (select 1 + g::bigint * 7919 % 1000000 from generate_series(1, 200) g)')).map(m => login(m.login_id))), one = () => members[Math.floor(Math.random() * members.length)]!;
const days = (await q(`select (now() - interval '99 days')::date::text a, (now() at time zone 'Asia/Kolkata')::date::text b, (now() - interval '365 days')::date::text y`))[0], range = `from=${days.a}&to=${days.b}`, year = `from=${days.y}&to=${days.b}`, R = '/api/admin/reports';

await once('dashboard, counted again', 1000, async () => ok(await boss.get('/api/admin/dashboard')));
for (const [name, path] of [['sales of a whole year', `sales?${year}&by=month`], ['income of a year', `income?${year}`], ['newest members, first page', 'members'], ['members of a year', `members?${year}`], ['blocked members of a year (few)', `members?${year}&status=blocked`], ['the biggest team', 'members?team=ALM0000001'], ['Red people in the biggest team', 'members?team=ALM0000001&type=red'], ['money received, 100 days', `transactions?${range}`], ['refunds, 100 days', `transactions?${range}&kind=refunded`], ['GST, 100 days with totals', `gst?${range}`], ['TDS, 100 days', `tds?${range}`]] as const)
  await once(`report: ${name}`, 1000, async () => ok(await boss.get(`${R}/${path}`)));
const download = async (path: string) => { const r = await fetch(`${API}${R}/${path}`, { headers: { cookie: `almighty_session=${boss.cookies.get('almighty_session')}` } }); let size = 0, lines = 0; for await (const part of r.body! as unknown as AsyncIterable<Uint8Array>) { size += part.length; for (const c of part) if (c === 10) lines++; } if (r.status !== 200) throw Error(String(r.status)); return { lines, mb: (size / 1e6).toFixed(0) }; };
for (const [name, path] of [['all members of a year', `members?${year}&format=csv`], ['GST, 100 days', `gst?${range}&format=csv`], ['money received, 100 days', `transactions?${range}&format=csv`]] as const) { const r = await once(`download: ${name}`, 60_000, () => download(path)); console.log(`     ${r.lines} lines, ${r.mb} MB`); }

// The pages that everybody opens, also while somebody downloads a very big list.
const far = async (path: string) => { const p = ok(await boss.get(path)); return `${path}&after=${encodeURIComponent(p.next)}`; }, late = [await far(`${R}/transactions?${range}`), await far(`${R}/gst?${range}`), await far(`${R}/members?team=ALM0000001`)], big = download(`members?${year}&format=csv`);
const works: [string, number, number, () => Promise<any>][] = [['Pages, news and contact', 300, 50, () => new Browser().get('/api/store/content/company')], ['Messages of a member', 300, 50, () => one().get('/api/notifications')], ['Mark as read', 800, 50, () => one().post('/api/notifications', { upTo: 1000 })], ['Who am I, with new messages', 300, 50, () => one().get('/api/auth/me')], ['Tickets of a member', 300, 50, () => one().get('/api/member/tickets')],
  ['Staff: open tickets', 500, 10, () => boss.get('/api/admin/tickets')], ['Staff: closed tickets of one topic', 500, 10, () => boss.get('/api/admin/tickets?status=closed&topicId=3')], ['Staff: tickets of one member', 500, 10, () => boss.get('/api/admin/tickets?search=ALM0007920')], ['Staff: dashboard', 1000, 10, () => boss.get('/api/admin/dashboard')], ['Staff: next page of money received', 1000, 10, () => boss.get(late[0]!)], ['Staff: next page of GST', 1000, 10, () => boss.get(late[1]!)], ['Staff: next page of a team', 1000, 10, () => boss.get(late[2]!)]];
for (const [name, limit, people, work] of works) await measure(name, limit, people, .8, work); await big;

const [{ c: before }] = await q('select count(*)::int c from notifications'), day = days.b; await q('delete from jobs');
await q(`insert into jobs (kind, payload) select 'payout_messages', jsonb_build_object('message', 'payout_approved', 'runId', r) from generate_series(1, 5) r`); let a = performance.now(); await makeMessages(20); let s = (performance.now() - a) / 1000; const [{ c: made }] = await q('select count(*)::int c from notifications'); console.log(`payout messages: ${made - before} in ${s.toFixed(1)} s`);
await q(`insert into jobs (kind, payload) values ('purchase_reminders', $1)`, [JSON.stringify({ message: 'purchase_reminders', day, until: day })]); a = performance.now(); await makeMessages(10); s = (performance.now() - a) / 1000; const [j] = await q(`select done_at, payload->>'after' last from jobs where kind = 'purchase_reminders'`); console.log(`purchase reminders: ${j.done_at ? 'all members' : `the first ${j.last} members`} in ${s.toFixed(1)} s`); await q('delete from jobs');
say('finished'); await db.end(); await pool.end();
