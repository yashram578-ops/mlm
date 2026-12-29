// Speed of the KYC and payout APIs with 10 lakh members. First: test:load and test:income-speed. Then: npm run test:payout-speed -- --no-build
// It uses the approved week and month that the income test made. Everything here is made-up data in the test database.
import { randomUUID } from 'node:crypto';
import { pool } from '../src/server/db.ts';
import { encrypt } from '../src/server/secret.ts';
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, API = process.env.API!, T0 = performance.now();
const once = async <T>(name: string, limit: number, work: () => Promise<T>): Promise<T> => { const a = performance.now(), r = await work(), ms = performance.now() - a; console.log(`${ms <= limit ? 'ok  ' : 'LOOK'} ${name.padEnd(48)} ${ms.toFixed(0)} ms | limit ${limit} ms`); return r; };
const runs = await q(`select r.id, p.kind, (r.summary->>'members')::int members, (r.summary->>'toPay')::int pay, r.summary from payout_runs r join periods p on p.id = r.period_id where r.applied_at is not null and not r.is_empty order by (r.summary->>'members')::int desc`), big = runs[0]; if (!big) throw Error('first run test:income-speed');
for (const r of runs) console.log(`     ${r.kind}: ${JSON.stringify(r.summary)}`);
const login = async (loginId: number) => { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; };
const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [`${randomUUID()}@example.test`]); await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed Owner', $2, $2, true)`, [l.id, randomUUID()]); const boss = await login(l.id);
const members = await Promise.all((await q(`select m.login_id from (select member_id from payouts where run_id = $1 order by md5(id::text) limit 200) x join members m on m.id = x.member_id`, [big.id])).map(m => login(m.login_id))), one = () => members[Math.floor(Math.random() * members.length)]!, pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)]!;
// The made-up accounts are written with the key of this run, only for the people in the next files.
await q(`update kyc_requests k set bank_account_encrypted = $2 where k.status = 'approved' and k.member_id in (select member_id from payouts where run_id = $1 and status = 'ready' order by id limit 40000)`, [big.id, encrypt('50100000000001')]);

const at = `/api/admin/payouts/${big.id}`, file = async (body: object) => { const r = await fetch(`${API}${at}/bank-file`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', cookie: `almighty_session=${boss.cookies.get('almighty_session')}` } }), text = await r.text(); if (r.status !== 200) throw Error(text); return { id: Number(r.headers.get('x-file-id')), rows: text.split('\r\n').length - 2 }; };
const f1 = await once('make a bank file', 5000, () => file({})), f2 = await once('make the next one', 5000, () => file({})); console.log(`     ${f1.rows} and ${f2.rows} payouts`);
await once('download the same file again', 3000, () => file({ fileId: f1.id })); const [before] = await q('select count(*)::int c from ledger_journals');
console.log('    ', JSON.stringify(ok(await once('mark a whole file as paid', 5000, () => boss.post(`${at}/results`, { fileId: f1.id, result: 'paid', reference: 'UTR1' }))))); const [after] = await q('select count(*)::int c from ledger_journals'); if (after.c - before.c !== f1.rows) throw Error('the money book has another number of payments');
const some = await q('select id from payouts where bank_file_id = $1 order by id limit 500', [f2.id]); ok(await once('500 payouts, each with its own result', 1500, () => boss.post(`${at}/results`, { results: some.map((p, i) => i % 5 ? { payoutId: p.id, result: 'paid', reference: `UTR${i}` } : { payoutId: p.id, result: 'failed', reason: 'Account is closed' }) })));
await q('vacuum analyze payouts');

const [lo] = await q('select min(id) a, max(id) b from payouts where run_id = $1', [big.id]), codes = (await q('select m.member_code c from payouts p join members m on m.id = p.member_id where p.run_id = $1 order by md5(p.id::text) limit 200', [big.id])).map(x => x.c), month = (await q('select ends_on::text e from periods p join payout_runs r on r.period_id = p.id where r.id = $1', [big.id]))[0].e.slice(0, 7);
const paper = async () => { const r = await fetch(`${API}/api/member/papers/${month}`, { headers: { cookie: `almighty_session=${one().cookies.get('almighty_session')}` } }); await r.text(); return { status: r.status }; }, from = () => lo.a + Math.floor(Math.random() * (lo.b - lo.a));
for (const f of ['all', 'waitForKyc', 'blocked', 'overLimit', 'samePan', 'failed']) await once(`first page with totals, ${f}`, 1000, async () => ok(await boss.get(`${at}?show=${f}`)));
const works: [string, number, number, () => Promise<any>][] = [['Member: payouts', 300, 50, () => one().get('/api/member/payouts')], ['Member: KYC', 300, 50, () => one().get('/api/member/kyc')], ['Member: monthly statement', 500, 50, paper],
  ['Staff: all payout lists', 500, 10, () => boss.get('/api/admin/payouts')], ['Staff: one list with totals', 1000, 5, () => boss.get(at)], ['Staff: a later page', 500, 10, () => boss.get(`${at}?from=${from()}`)], ['Staff: find one member in the list', 1000, 5, () => boss.get(`${at}?from=1&search=${pick(codes)}`)],
  ['Staff: KYC waiting', 500, 10, () => boss.get('/api/admin/kyc')], ['Staff: KYC of one member', 500, 10, () => boss.get(`/api/admin/kyc?search=${pick(codes)}`)], ['Staff: nano cards to send', 500, 10, () => boss.get('/api/admin/members?nanoCard=waiting')]];
for (const [name, limit, people, work] of works) await measure(name, limit, people, 2, work);
console.log(`finished: ${((performance.now() - T0) / 1000).toFixed(0)} s`); await db.end(); await pool.end();
