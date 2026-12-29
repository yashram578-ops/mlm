import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { pool } from '../src/server/db.ts';
import { prepareIncome } from '../src/server/income.ts';
import { isAadhaar } from '../src/server/kyc.ts';
import { addDays, periodOf } from '../src/server/periods.ts';
import { encrypt, fingerprint } from '../src/server/secret.ts';
import { Browser, db, ok, refused } from './client.ts';

const RS = 100, PW = 'Green-Mango-42', OWNER = 'owner@example.test', API = process.env.API!, owner = new Browser();
const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
type P = { id: number; place: number; loginId: number; code: string };
let monday = '', spine: P, n = 0, mobile = 8600000000, accountNo = 50100000000000;
const W = (week: number, day = 0) => addDays(monday, week * 7 + day), midnight = (day: string) => new Date(Date.parse(`${day}T00:11:00+05:30`));

async function inside(p: { loginId: number }): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [p.loginId, token]); b.cookies.set('almighty_session', token); return b; }
async function staff(access: string[]) { const { admin } = ok(await owner.post('/api/admin/admins', { fullName: `Pay Staff ${String.fromCharCode(65 + n++ % 26)}`, email: `kyc${randomUUID().slice(0, 8)}@example.test`, mobile: String(++mobile), access, password: PW }));
  await q('update logins set must_change_password = false, password_hash = (select password_hash from logins where login_name = $2) where id = $1', [admin.loginId, OWNER]); return { b: await inside(admin), id: admin.id as number }; }
const open = (b: Browser, path: string, body?: unknown) => fetch(API + path, { method: body ? 'POST' : 'GET', body: body === undefined ? undefined : JSON.stringify(body), headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
async function period(day: string) { const { from, to } = periodOf('week', day, 7); await q(`insert into periods (kind, starts_on, ends_on) values ('week', $1, $2) on conflict do nothing`, [from, to]); return (await q(`select id from periods where kind = 'week' and starts_on = $1`, [from]))[0].id; }
async function person(up: P, side: 'L' | 'R', o: { green?: string; sponsor?: P; pan?: string } = {}): Promise<P> {
  const no = String(6000000 + ++n), code = `ALM${no}`, [m] = await q(`with l as (insert into logins (kind, login_name, password_hash) values ('member', 'alm' || $1, 'x') returning id), p as (insert into tree_places (parent_id, side) values ($2, $3) returning id) select l.id login, p.id place from l, p`, [no, up.place, side]);
  const [x] = await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ($1, $2, $3, $4, 'Meena Shah', '1990-01-01', $5, $6, $7, '123K', '2099-01-01', $8, 'active', $9) returning id`,
    [code, m.login, (o.sponsor ?? up).id, m.place, String(++mobile), o.pan ?? `P${no}`, encrypt('ABCPS1234K'), o.green ? 'green' : 'red', o.green ? `${o.green}T12:00:00+05:30` : null]);
  const p = { id: x.id, place: m.place, loginId: m.login, code }; if (o.green) await green(p, o.green); return p;
}
const green = async (p: P, day: string) => { await q(`insert into team_events (event_key, kind, place_id, member_id, period_id, period_kind, happened_at) values ('green:' || $1::bigint, 'green', $2, $1, $3, 'week', $4)`, [p.id, p.place, await period(day), `${day}T12:00:00+05:30`]); };
async function root(pan?: string): Promise<P> { const r = await person(spine, 'L', { green: W(-1), pan }); spine = await person(spine, 'R', { green: W(-1) }); return r; }
const ends = new Map<string, P>();
/** New Greens on one side: ₹500 of sponsor income for each, and no pair. */
async function bring(p: P, count: number, day: string, side: 'L' | 'R' = 'L') { let at = ends.get(p.id + side); for (let i = 0; i < count; i++) at = await person(at ?? p, at ? 'L' : side, { green: day, sponsor: p }); ends.set(p.id + side, at!); }
/** KYC that is already approved. */
async function kyc(p: P, account = String(++accountNo)) {
  const files = []; for (let i = 0; i < 4; i++) files.push((await q(`insert into files (storage_key, purpose, is_private, mime_type, size_bytes, uploaded_by) values ($1, 'kyc', true, 'image/jpeg', 10, $2) returning id`, [randomUUID(), p.loginId]))[0].id);
  await q(`insert into kyc_requests (member_id, status, aadhaar_encrypted, aadhaar_last4, bank_holder, bank_name, bank_account_encrypted, bank_account_last4, bank_account_hash, ifsc, pan_file_id, aadhaar_front_file_id, aadhaar_back_file_id, passbook_file_id, nominee_name, nominee_relation, reviewed_by, reviewed_at)
    values ($1, 'approved', $2, '1111', 'Meena Shah', 'Test Bank', $3, $4, $5, 'SBIN0001234', $6, $7, $8, $9, 'Asha', 'mother', 1, now())`, [p.id, encrypt('x'), encrypt(account), account.slice(-4), fingerprint('bank-account', 'SBIN' + account), ...files]); return account;
}
let admins: number[] = [];
const sqlApprove = (run: number) => q(`update payout_runs set status = 'approved', checked_by = $2, checked_at = now(), approved_by = $3, approved_at = now() where id = $1 and status = 'prepared'`, [run, ...admins]);
/** Prepares lists until the one of this week, and approves everything before it. */
async function weekList(week: number): Promise<number> { for (let r = await prepareIncome(midnight(W(week + 1))); r; r = await prepareIncome(midnight(W(week + 1)))) { if (r.kind === 'week' && r.from === W(week)) return r.runId; await sqlApprove(r.runId); } throw Error(`no list for week ${week}`); }
const save = async (week: number) => { await prepareIncome(midnight(W(week))); };                       // the worker comes by; nothing new is over yet
const payout = async (run: number, p: P) => (await q('select * from payouts where run_id = $1 and member_id = $2', [run, p.id]))[0];
const amounts = (x: any) => [x.earned_paise, x.held_before_paise, x.tds_paise, x.nano_fee_paise, x.net_paise].map(v => v / RS);
const balance = async (p: P) => (await q('select coalesce(sum(e.amount_paise), 0)::bigint b from ledger_entries e join ledger_accounts a on a.id = e.account_id where a.member_id = $1', [p.id]))[0].b / RS;
const readFile = async (r: Response) => { assert.equal(r.status, 200, await r.clone().text()); const text = await r.text(), lines = text.trim().split('\r\n').map(l => l.split(',')); return { id: Number(r.headers.get('x-file-id')), text, rows: new Map(lines.slice(1).map(l => [l[5]!, l])) }; };

let checker: Awaited<ReturnType<typeof staff>>, approver: typeof checker, cashier: typeof checker, reviewer: typeof checker;
const p: Record<string, P> = {}, accounts: Record<string, string> = {};
let run0 = 0;

before(async () => {
  if ((await owner.login(OWNER, PW)).status !== 200) { ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW })); }
  const [{ d }] = await q(`select greatest((now() at time zone 'Asia/Kolkata')::date + 62, (select max(ends_on) from periods))::text d`) as [{ d: string }]; monday = addDays(periodOf('week', addDays(d, 8), 7).to, 1);
  for (const day of ['2020-01-03', W(-3)]) {                                    // a small weekly limit of ₹3,000, so the limit is easy to reach
    const [plan] = await q(`insert into plan_versions (effective_from, green_joining_paise, orange_min_paise, sponsor_income_paise, pair_income_paise, weekly_pair_limit_paise, week_closes_on, red_valid_days, orange_upgrade_days, orange_monthly_min_paise, nano_greens_each_side, nano_card_fee_paise, nano_bonus_each_side, nano_bonus_paise, max_accounts_per_pan, max_accounts_per_mobile, tds_bp)
      values ($1, 899000, 200000, 50000, 100000, 300000, 7, 15, 30, 100000, 10, 50000, 10, 0, 7, 7, 200) returning id`, [day]);
    await q(`insert into plan_levels (plan_version_id, level_no, name, min_pairs, commission_bp, monthly_min_paise) select $1, level_no, name, min_pairs, coalesce(commission_bp, 300), 200000 from plan_levels where plan_version_id = 1`, [plan.id]); await q(`update plan_versions set status = 'active' where id = $1`, [plan.id]);
  }
  checker = await staff(['payouts:view', 'payouts:check', 'payouts:approve']); approver = await staff(['payouts:view', 'payouts:check', 'payouts:approve']); cashier = await staff(['payouts:view', 'payouts:export', 'payouts:edit']); reviewer = await staff(['kyc:view', 'kyc:approve', 'members:view', 'members:edit']); admins = [checker.id, approver.id];
  let [top] = await q('select id, place_id place, login_id "loginId" from members where place_id = (select id from tree_places where parent_id is null)');
  if (!top) { const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', 'alm9999999', 'x') returning id`), [x] = await q('insert into tree_places default values returning id'); [top] = await q(`insert into members (member_code, login_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, red_expires_on, type, status, green_at) values ('ALM9999999', $1, $2, 'Top Person', '1980-01-01', '9222222222', 'x', 'x', '234K', current_date, 'green', 'active', now()) returning id, place_id place, login_id "loginId"`, [l.id, x.id]); }
  const [free] = await q(`select n.parent place, n.on_side side from nearest_empty_place($1, 'L') n`, [top.place]), [above] = await q('select id from members where place_id = $1', [free.place]); spine = await person({ id: above.id, place: free.place, loginId: 0, code: '' }, free.side, { green: W(-1) });
});
after(async () => { await db.end(); await pool.end(); });

// ----- KYC -----

const goodAadhaar = (() => { for (let i = 0; i < 10; i++) if (isAadhaar(`23412341234${i}`)) return `23412341234${i}`; throw Error('no check digit'); })();
test('Aadhaar numbers: the check digit finds typing mistakes', () => {
  assert.equal(isAadhaar('999941057058'), true); assert.equal(isAadhaar('999941057059'), false); assert.equal(isAadhaar('999914057058'), false); assert.equal(isAadhaar('123412341234'), false); assert.equal(isAadhaar('99994105705'), false);
  for (let i = 0; i < 12; i++) for (let d = 0; d < 10; d++) { const x = goodAadhaar.slice(0, i) + d + goodAadhaar.slice(i + 1); if (x !== goodAadhaar) assert.equal(isAadhaar(x), false); }
});
test('KYC: send, look, reject one part, correct it, approve, locked', async () => {
  const m = p.kyc = await root(), other = await root(), b = await inside(m), at = '/api/member/kyc'; assert.deepEqual([(await b.get(at)).data.kyc.status, (await b.get(at)).data.kyc.details], ['not_sent', null]);
  const photo = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#a73' } }).jpeg().toBuffer();
  const upload = async (who: Browser) => { const r = await fetch(`${API}/api/files?purpose=kyc`, { method: 'POST', body: new Uint8Array(photo), headers: { 'content-type': 'image/jpeg', cookie: `almighty_session=${who.cookies.get('almighty_session')}` } }), d = await r.json() as any; assert.equal(r.status, 200, JSON.stringify(d)); return d.file.id as number; };
  const ids = [await upload(b), await upload(b), await upload(b), await upload(b)] as const, foreign = await upload(await inside(other)), account = '001234567890';
  const all = { panFileId: ids[0], aadhaar: `${goodAadhaar.slice(0, 4)} ${goodAadhaar.slice(4, 8)} ${goodAadhaar.slice(8)}`, aadhaarFrontFileId: ids[1], aadhaarBackFileId: ids[2], bankHolder: 'MEENA  SHAH', bankName: 'State Bank', bankAccount: account, ifsc: 'sbin0001234', passbookFileId: ids[3], nomineeName: 'Asha Shah', nomineeRelation: 'mother' };
  for (const bad of [{ aadhaar: '234123412345' }, { bankAccount: '12' }, { ifsc: 'SBIN1001234' }, { nomineeRelation: 'boss' }, { bankHolder: '=1+1' }, { extra: 1 }]) refused(await b.post(at, { ...all, ...bad }), 400, 'CHECK_DETAILS');
  const { nomineeName: _, ...missing } = all, part = await b.post(at, missing); refused(part, 400, 'CHECK_DETAILS'); assert.deepEqual(part.data.error.details.fields, [{ field: 'nomineeName', message: 'This is needed.' }]);
  refused(await b.post(at, { ...all, panFileId: foreign }), 400, 'PHOTO_NOT_FOUND'); refused(await b.post(at, { ...all, panFileId: ids[1] }), 400, 'PHOTO_NOT_FOUND');
  const two = await Promise.all([b.post(at, all), b.post(at, all)]); assert.deepEqual(two.map(r => r.status).sort(), [200, 409]);                             // a double tap
  const mine = ok(await b.get(at)); assert.deepEqual([mine.kyc.status, mine.kyc.details.aadhaar, mine.kyc.details.bankAccount, mine.kyc.pan], ['pending', `XXXX XXXX ${goodAadhaar.slice(8)}`, 'XXXXXX7890', 'XXXXXX123K']); assert.ok(!JSON.stringify(mine).includes(goodAadhaar) && !JSON.stringify(mine).includes(account)); refused(await b.post(at, all), 409, 'KYC_WAITING');
  const [saved] = await q('select * from kyc_requests where member_id = $1', [m.id]); assert.ok(!Buffer.concat([saved.aadhaar_encrypted, saved.bank_account_encrypted]).toString('latin1').includes(account)); assert.equal(saved.ifsc, 'SBIN0001234');
  // Staff: the list hides numbers, opening one shows them and is written down
  const viewer = await staff(['kyc:view']), list = ok(await viewer.b.get('/api/admin/kyc')).requests, r = list.find((x: any) => x.memberId === m.id); assert.ok(r && !JSON.stringify(list).includes(account)); assert.equal(ok(await viewer.b.get(`/api/admin/kyc?search=${m.code}`)).requests.length, 1); refused(await viewer.b.get('/api/admin/kyc?search=x'), 400, 'CHECK_DETAILS');
  await kyc(other, account); const seen = ok(await viewer.b.get(`/api/admin/kyc/${r.id}`)).request; assert.deepEqual([seen.aadhaar, seen.bankAccount, seen.pan, seen.bankNameMatches], [goodAadhaar, account, 'ABCPS1234K', true]); assert.deepEqual(seen.otherPeopleWithSameBankAccount.map((x: any) => x.code), [other.code]); assert.equal(seen.panHash, undefined); assert.equal(seen.accountHash, undefined);
  assert.equal((await q(`select count(*)::int c from audit_log where action = 'kyc_opened' and entity_id = $1 and admin_id = $2`, [String(r.id), viewer.id]))[0].c, 1); assert.equal((await open(viewer.b, `/api/files/${ids[0]}`)).status, 200); assert.equal((await open(await inside(other), `/api/files/${ids[0]}`)).status, 404);
  const decide = (who: Browser, body: unknown, id = r.id) => who.post(`/api/admin/kyc/${id}/decide`, body); refused(await decide(viewer.b, { decision: 'approve' }), 403, 'NOT_ALLOWED'); refused(await (await staff(['payouts:view'])).b.get(`/api/admin/kyc/${r.id}`), 403, 'NOT_ALLOWED'); refused(await b.get('/api/admin/kyc'), 403, 'NOT_ALLOWED');
  refused(await decide(reviewer.b, { decision: 'reject', reason: 'The photo is dark' }), 400, 'CHECK_DETAILS'); refused(await decide(reviewer.b, { decision: 'approve' }, 99999999), 404, 'NOT_FOUND'); ok(await decide(reviewer.b, { decision: 'reject', reason: 'The passbook photo is dark', wrongParts: ['bank', 'bank'] })); refused(await decide(reviewer.b, { decision: 'approve' }), 409, 'ALREADY_DECIDED');
  const back = ok(await b.get(at)).kyc; assert.deepEqual([back.status, back.rejectReason, back.wrongParts], ['rejected', 'The passbook photo is dark', ['bank']]);
  const passbookFileId = await upload(b); ok(await b.post(at, { passbookFileId, bankAccount: '001234567899' })); const [again] = await q(`select * from kyc_requests where member_id = $1 and status = 'pending'`, [m.id]); assert.deepEqual([again.passbook_file_id, again.pan_file_id, again.bank_account_last4, again.aadhaar_last4], [passbookFileId, ids[0], '7899', goodAadhaar.slice(8)]);
  const both = await Promise.all([decide(reviewer.b, { decision: 'approve' }, again.id), decide(owner, { decision: 'approve' }, again.id)]); assert.deepEqual(both.map(x => x.status).sort(), [200, 409]); refused(await b.post(at, { bankName: 'Other Bank' }), 409, 'KYC_LOCKED'); refused(await decide(reviewer.b, { decision: 'approve' }), 409, 'ALREADY_DECIDED');
  // Later the bank refuses the account: staff ask for it again
  ok(await decide(reviewer.b, { decision: 'reject', reason: 'The bank account is closed', wrongParts: ['bank'] }, again.id)); assert.equal(ok(await b.get(at)).kyc.status, 'rejected'); assert.equal((await q(`select count(*)::int c from jobs where kind = 'member_message' and (payload->>'memberId')::bigint = $1`, [m.id]))[0].c, 3);
  const red = await person((await root()), 'L'); refused(await (await inside(red)).post(at, all), 409, 'PAY_FIRST');
});

// ----- A sample week with two admins -----

test('a week: everybody gets the right amount', async () => {
  for (const name of ['a', 'nano', 'held', 'released', 'blocked', 'bank', 'later']) p[name] = await root(); p.twin1 = await root('SAME'); p.twin2 = await root('SAME'); p.limit = await root();
  for (const name of ['a', 'nano', 'blocked', 'bank', 'later', 'twin1', 'twin2', 'limit']) accounts[name] = await kyc(p[name]!);
  await bring(p.a!, 8, W(0)); await bring(p.nano!, 1, W(0)); await bring(p.held!, 4, W(0)); await bring(p.released!, 1, W(0)); await bring(p.blocked!, 1, W(0)); await bring(p.bank!, 2, W(0)); await bring(p.later!, 1, W(0)); await bring(p.twin1!, 1, W(0)); await bring(p.twin2!, 1, W(0)); await bring(p.limit!, 6, W(0)); await bring(p.limit!, 5, W(0), 'R');
  await q(`update members set nano_achieved_at = now() where id = $1`, [p.nano!.id]); await q(`update members set status = 'blocked', blocked_reason = 'by_admin' where id = $1`, [p.blocked!.id]);
  run0 = await weekList(0); const row = async (k: string) => { const x = await payout(run0, p[k]!); return [...amounts(x), x.status, x.hold_reason]; };
  assert.deepEqual(await row('a'), [4000, 0, 80, 0, 3920, 'ready', null]); assert.deepEqual(await row('nano'), [500, 0, 10, 0, 490, 'ready', null]);             // too small for the card
  assert.deepEqual(await row('held'), [2000, 0, 0, 0, 2000, 'held', 'kyc']); assert.deepEqual(await row('blocked'), [500, 0, 0, 0, 500, 'held', 'blocked']);
  assert.deepEqual(await row('limit'), [11 * 500 + 3000, 0, 170, 0, 8330, 'ready', null]); assert.equal((await payout(run0, p.limit!)).lost_paise, 2000 * RS); assert.equal((await payout(run0, p.twin2!)).same_pan, 2);
  const view = ok(await checker.b.get(`/api/admin/payouts/${run0}`)), s = view.run.summary, [sum] = await q(`select count(*)::int members, sum(earned_paise)::bigint earned, (select sum(amount_paise)::bigint from incomes where run_id = $1) incomes, sum(net_paise) filter (where status = 'ready')::bigint pay from payouts where run_id = $1`, [run0]);
  assert.deepEqual([s.members, s.earnedPaise, s.toPayPaise, s.earnedPaise], [sum.members, sum.earned, sum.pay, sum.incomes]); assert.equal(s.byKind.sponsor + s.byKind.pair, s.earnedPaise); assert.deepEqual([view.run.status, view.run.earlierRejected.length, view.run.bankFiles.length], ['prepared', 0, 0]);
  const show = async (f: string) => ok(await checker.b.get(`/api/admin/payouts/${run0}?${f}`)).payouts.map((x: any) => x.code); assert.deepEqual(await show('show=blocked'), [p.blocked!.code]); assert.deepEqual(await show('show=samePan'), [p.twin1!.code, p.twin2!.code]); assert.ok((await show('show=overLimit')).includes(p.limit!.code)); assert.ok(!(await show('show=ready')).includes(p.held!.code)); assert.deepEqual(await show(`search=${p.a!.code}`), [p.a!.code]);
  refused(await checker.b.get(`/api/admin/payouts/${run0}?show=x`), 400, 'CHECK_DETAILS'); refused(await checker.b.get('/api/admin/payouts/99999999'), 404, 'NOT_FOUND'); refused(await reviewer.b.get('/api/admin/payouts'), 403, 'NOT_ALLOWED');
  // Every page together shows everybody once
  const seen: number[] = []; let from = 0; do { const r = ok(await checker.b.get(`/api/admin/payouts/${run0}${from ? `?from=${from}` : ''}`)); seen.push(...r.payouts.map((x: any) => x.id)); from = r.next; } while (from); assert.deepEqual([seen.length, new Set(seen).size], [sum.members, sum.members]);
  // The member sees nothing yet
  const mine = ok(await (await inside(p.a!)).get('/api/member/payouts')); assert.deepEqual([mine.payouts.length, mine.onTheWayPaise], [0, 0]); assert.equal(ok(await (await inside(p.held!)).get('/api/member/kyc')).kyc.heldPaise, 0);
});
test('two different admins, a password, and a rejected list is made again', async () => {
  const at = `/api/admin/payouts/${run0}`, yes = { decision: 'approve', password: PW }; refused(await approver.b.post(`${at}/approve`, yes), 409, 'STEP_NOT_POSSIBLE'); refused(await cashier.b.post(`${at}/check`), 403, 'NOT_ALLOWED'); refused(await cashier.b.post(`${at}/bank-file`), 409, 'NOT_APPROVED');
  const two = await Promise.all([checker.b.post(`${at}/check`), checker.b.post(`${at}/check`)]); assert.deepEqual(two.map(r => r.status).sort(), [200, 409]);
  refused(await checker.b.post(`${at}/approve`, yes), 409, 'OTHER_ADMIN_NEEDED'); refused(await approver.b.post(`${at}/approve`, { ...yes, password: 'wrong' }), 403, 'WRONG_PASSWORD'); refused(await approver.b.post(`${at}/approve`, { decision: 'approve' }), 400, 'CHECK_DETAILS'); refused(await approver.b.post(`${at}/approve`, { decision: 'reject' }), 400, 'CHECK_DETAILS');
  ok(await approver.b.post(`${at}/approve`, { decision: 'reject', reason: 'One member looks wrong' })); refused(await approver.b.post(`${at}/approve`, yes), 409, 'STEP_NOT_POSSIBLE');
  const old = await q('select member_id, earned_paise, net_paise, status from payouts where run_id = $1 order by member_id', [run0]), first = run0; run0 = await weekList(0); assert.notEqual(run0, first); assert.deepEqual(await q('select member_id, earned_paise, net_paise, status from payouts where run_id = $1 order by member_id', [run0]), old);
  const now = ok(await checker.b.get(`/api/admin/payouts/${run0}`)).run; assert.deepEqual(now.earlierRejected.map((x: any) => [x.id, x.reason]), [[first, 'One member looks wrong']]); assert.ok(ok(await checker.b.get('/api/admin/payouts?status=rejected')).runs.some((r: any) => r.id === first));
  ok(await checker.b.post(`/api/admin/payouts/${run0}/check`)); assert.equal((await q('select count(*)::int c from ledger_journals where run_id = $1', [run0]))[0].c, 0); ok(await approver.b.post(`/api/admin/payouts/${run0}/approve`, yes)); refused(await cashier.b.post(`/api/admin/payouts/${run0}/bank-file`), 409, 'STILL_SAVING');
  await save(1); assert.deepEqual([await balance(p.a!), await balance(p.held!), await balance(p.limit!)], [3920, 2000, 8330]); assert.equal((await q(`select count(*)::int c from audit_log where entity = 'payout_run' and entity_id = any($1)`, [[String(first), String(run0)]]))[0].c, 4);
});
test('bank file: right details, nobody twice, and the same file again', async () => {
  const at = `/api/admin/payouts/${run0}/bank-file`; assert.equal((await open(checker.b, at, {})).status, 403); await q(`update members set status = 'blocked', blocked_reason = 'by_admin' where id = $1`, [p.later!.id]);
  const two = await Promise.all([open(cashier.b, at, {}), open(cashier.b, at, {})]); assert.deepEqual(two.map(r => r.status).sort(), [200, 409]);
  const f = await readFile(two.find(r => r.status === 200)!); assert.deepEqual(f.rows.get(p.a!.code)!.slice(0, 4), ['Meena Shah', accounts.a, 'SBIN0001234', '3920.00']); assert.ok(!f.rows.has(p.held!.code) && !f.rows.has(p.blocked!.code) && !f.rows.has(p.later!.code));
  const again = await readFile(await open(cashier.b, at, { fileId: f.id })); assert.equal(again.text, f.text); assert.equal((await open(cashier.b, at, { fileId: 99999999 })).status, 404); const run = ok(await cashier.b.get(`/api/admin/payouts/${run0}`)).run; assert.deepEqual(run.bankFiles.map((x: any) => [x.id, x.payouts, x.sent]), [[f.id, f.rows.size, f.rows.size]]);
  await q(`update members set status = 'active', blocked_reason = null where id = $1`, [p.later!.id]); const next = await readFile(await open(cashier.b, at, {})); assert.deepEqual([...next.rows.keys()], [p.later!.code]); refused(await cashier.b.post(at), 409, 'NOTHING_TO_SEND');
  assert.equal((await q(`select count(*)::int c from audit_log where action like 'bank_file%' and entity_id = $1`, [String(run0)]))[0].c, 3);
});
test('results: paid, failed, again, and returned by the bank', async () => {
  const at = `/api/admin/payouts/${run0}/results`, id = async (k: string) => (await payout(run0, p[k]!)).id as number, state = async (k: string) => (await payout(run0, p[k]!)).status, a = await id('a'), bank = await id('bank'), held = await id('held'), save_ = (results: unknown[]) => cashier.b.post(at, { results }), fileOf = async (k: string) => (await payout(run0, p[k]!)).bank_file_id as number;
  refused(await checker.b.post(at, { results: [{ payoutId: a, result: 'paid', reference: 'UTR1' }] }), 403, 'NOT_ALLOWED'); for (const bad of [[], [{ payoutId: a, result: 'paid' }], [{ payoutId: a, result: 'failed' }], [{ payoutId: a, result: 'again' }, { payoutId: a, result: 'again' }]]) refused(await save_(bad), 400, 'CHECK_DETAILS');
  refused(await save_([{ payoutId: a, result: 'paid', reference: 'UTR1' }, { payoutId: held, result: 'paid', reference: 'UTR2' }]), 409, 'RESULT_NOT_POSSIBLE'); assert.equal(await state('a'), 'sent');   // all or nothing
  const paid = { payoutId: a, result: 'paid', reference: 'UTR100' }; assert.deepEqual(ok(await save_([paid, { payoutId: bank, result: 'failed', reason: 'Account is closed' }])), { saved: { paid: 1, failed: 1, again: 0 }, runStatus: 'approved' }); assert.equal(await balance(p.a!), 0); assert.equal(await balance(p.bank!), 980);
  assert.deepEqual(ok(await save_([paid])).saved, { paid: 0, failed: 0, again: 0 }); assert.equal(await balance(p.a!), 0); refused(await save_([{ payoutId: a, result: 'again' }]), 409, 'RESULT_NOT_POSSIBLE');
  // A closed account: KYC is asked again, so the payout waits. Then it goes in a new file with the new account
  const [k] = await q(`select id from kyc_requests where member_id = $1`, [p.bank!.id]); ok(await reviewer.b.post(`/api/admin/kyc/${k.id}/decide`, { decision: 'reject', reason: 'The account is closed', wrongParts: ['bank'] })); ok(await save_([{ payoutId: bank, result: 'again' }])); const file = `/api/admin/payouts/${run0}/bank-file`; refused(await cashier.b.post(file), 409, 'NOTHING_TO_SEND');
  const fresh = await kyc(p.bank!), f3 = await readFile(await open(cashier.b, file, {})); assert.equal(f3.rows.get(p.bank!.code)![1], fresh); assert.equal(f3.rows.size, 1);
  // The money comes back after it was marked as paid, and then it is paid after all
  ok(await cashier.b.post(at, { fileId: f3.id, result: 'paid', reference: 'UTR200' })); assert.equal(await balance(p.bank!), 0); ok(await save_([{ payoutId: bank, result: 'failed', reason: 'Returned' }])); assert.equal(await balance(p.bank!), 980); ok(await save_([{ payoutId: bank, result: 'paid', reference: 'UTR201' }])); assert.equal(await balance(p.bank!), 0);
  // The rest of the first file, all at once
  const rest = await cashier.b.post(at, { fileId: await fileOf('a'), result: 'paid', reference: 'UTR300' }); assert.equal(ok(rest).runStatus, 'approved'); assert.equal((await payout(run0, p.a!)).bank_reference, 'UTR100'); assert.equal(ok(await cashier.b.post(at, { fileId: await fileOf('later'), result: 'paid', reference: 'UTR301' })).runStatus, 'completed');
  const m = ok(await (await inside(p.a!)).get('/api/member/payouts')); assert.deepEqual([m.payouts[0].status, m.payouts[0].netPaise, m.payouts[0].bankLast4, m.payouts[0].bankReference, m.paidPaise], ['paid', 3920 * RS, accounts.a!.slice(-4), 'UTR100', 3920 * RS]); assert.ok(!JSON.stringify(m).includes(accounts.a!));
  const h = ok(await (await inside(p.held!)).get('/api/member/payouts')); assert.deepEqual([h.heldPaise, h.payouts[0].holdReason, h.kycStatus], [2000 * RS, 'kyc', 'not_sent']);
});
test('held money: safe for weeks, then added to the next weekly payout', async () => {
  await kyc(p.released!); await q(`update members set status = 'active', blocked_reason = null where id = $1`, [p.blocked!.id]); await bring(p.held!, 2, W(1)); await bring(p.nano!, 8, W(1));
  const run1 = await weekList(1); assert.deepEqual(amounts(await payout(run1, p.released!)), [0, 500, 10, 0, 490]); assert.deepEqual(amounts(await payout(run1, p.blocked!)), [0, 500, 10, 0, 490]); assert.deepEqual([...amounts(await payout(run1, p.held!)), (await payout(run1, p.held!)).status], [1000, 0, 0, 0, 1000, 'held']);
  assert.deepEqual(amounts(await payout(run1, p.nano!)), [4000, 0, 80, 500, 3420]);                                                                              // now the card is taken
  assert.equal((await q('select nano_fee_taken_at t from members where id = $1', [p.nano!.id]))[0].t, null); assert.equal((await payout(run0, p.released!)).status, 'held'); await sqlApprove(run1); await kyc(p.held!); await bring(p.held!, 1, W(2)); await bring(p.nano!, 8, W(2));
  const run2 = await weekList(2); assert.deepEqual(amounts(await payout(run2, p.held!)), [500, 3000, 70, 0, 3430]); assert.equal((await payout(run0, p.released!)).status, 'moved'); assert.deepEqual(amounts(await payout(run2, p.nano!)), [4000, 0, 80, 0, 3920]); assert.equal(await payout(run2, p.released!), undefined);      // the card only once
  assert.equal(await balance(p.held!), 3000); await sqlApprove(run2); await save(3); assert.equal(await balance(p.held!), 3430); await save(3); assert.equal(await balance(p.held!), 3430);
  const last = ok(await checker.b.get(`/api/admin/payouts/${run2}`)).run.last; assert.equal(last.id, run1);
});
test('nano card: paid for, sent once, with the address', async () => {
  const at = `/api/admin/members/${p.nano!.id}/status`, waiting = async () => ok(await reviewer.b.get('/api/admin/members?nanoCard=waiting')).members.map((m: any) => m.code); assert.ok((await waiting()).includes(p.nano!.code)); assert.deepEqual(ok(await reviewer.b.get(`/api/admin/members?nanoCard=waiting&type=green&search=${p.nano!.code}`)).members.length, 1); refused(await reviewer.b.patch(`/api/admin/members/${p.a!.id}/status`, { nanoCardSent: true }), 409, 'CARD_NOT_PAID');
  await q(`insert into addresses (member_id, house, area, city, state_code, pincode, is_default) values ($1, '12 Rose', 'Bhadra', 'Ahmedabad', '24', '382001', true)`, [p.nano!.id]); const m = ok(await reviewer.b.patch(at, { nanoCardSent: true })).member; assert.ok(m.nanoCardSentAt); assert.equal(m.address.house, '12 Rose'); const again = ok(await reviewer.b.patch(at, { nanoCardSent: true })).member; assert.equal(again.nanoCardSentAt, m.nanoCardSentAt); assert.ok(!(await waiting()).includes(p.nano!.code));
  assert.equal((await q(`select count(*)::int c from audit_log where action = 'nano_card_sent' and entity_id = $1`, [String(p.nano!.id)]))[0].c, 1); refused(await reviewer.b.patch(at, { nanoCardSent: false }), 400, 'CHECK_DETAILS'); refused(await reviewer.b.patch(at, { blocked: true }), 400, 'CHECK_DETAILS'); ok(await reviewer.b.patch(at, { blocked: true, reason: 'Test of the old way' })); ok(await reviewer.b.patch(at, { blocked: false, reason: 'Test of the old way' }));
});
test('statement and welcome letter, in three languages', async () => {
  const month = W(0, 6).slice(0, 7), b = await inside(p.a!), page = async (paper: string, who = b) => { const r = await open(who, `/api/member/papers/${paper}`); return { status: r.status, type: r.headers.get('content-type'), csp: r.headers.get('content-security-policy'), text: await r.text() }; };
  // The sample weeks are in the future, so they are moved to a month that is over
  const past = '2021-03', [r] = await q('select period_id from payout_runs where id = $1', [run0]); await q('update periods set starts_on = $2, ends_on = $3 where id = $1', [r.period_id, `${past}-01`, `${past}-07`]);
  try {
    assert.equal((await page(month)).status, 404); const s = await page(past); assert.equal(s.status, 200); assert.match(s.type!, /text\/html/); assert.match(s.csp!, /default-src 'none'/); for (const part of ['Statement for March 2021', p.a!.code, 'XXXXXX123K', 'Sponsor income', '4,000.00', '3,920.00', '80.00', 'UTR100', 'Paid']) assert.ok(s.text.includes(part), part); assert.ok(!s.text.includes(accounts.a!));
    const none = await page(past, await inside(p.kyc!)); assert.match(none.text, /No approved income/); await q(`update members set language = 'hi' where id = $1`, [p.a!.id]); assert.match((await page(past)).text, /भुगतान हो गया/); await q(`update members set language = 'gu', full_name = '<b>Meena</b>' where id = $1`, [p.a!.id]); const gu = await page(past); assert.match(gu.text, /ચૂકવાઈ ગયું/); assert.ok(!gu.text.includes('<b>Meena</b></b>'));
  } finally { await q('update periods set starts_on = $2, ends_on = $3 where id = $1', [r.period_id, W(0), W(0, 6)]); }
  const [old] = await q(`select value from company_settings where key = 'shop'`); await q(`insert into company_settings (key, value) values ('shop', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ ...old?.value, seller: { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' } })]);
  await q(`update members set language = 'en', full_name = 'Meena Shah' where id = $1`, [p.a!.id]); const l = await page('welcome-letter'); for (const part of ['Welcome letter', 'Dear Meena Shah', p.a!.code, 'Almighty Test']) assert.ok(l.text.includes(part), part);
  assert.match(l.text, /This letter confirms that Meena Shah joined Almighty Test as a member on \d+ \w+ \d{4}/); assert.ok(l.text.includes('Joined on') && l.text.includes('Brought in by') && l.text.includes('Authorised signature'));
  // The receipt of one payout: number, dates, every income, what was taken off, and the bank
  const box = ok(await b.get('/api/member/payouts')).payouts, paid = box.find((x: any) => x.status === 'paid'), slip = await page(`receipt-${paid.id}`); assert.equal(paid.receiptNo, `PAY-${String(paid.id).padStart(7, '0')}`); for (const part of [paid.receiptNo, 'Payout receipt', 'Meena Shah', p.a!.code, 'Sponsor income', 'became Green on', '4,000.00', '− 80.00', '3,920.00', 'ending in', paid.bankReference, 'Paid on']) assert.ok(slip.text.includes(part), part); assert.ok(!slip.text.includes(accounts.a!)); assert.match(slip.csp!, /default-src 'none'/);
  const card = (await q('select id from payouts where member_id = $1 and nano_fee_paise > 0', [p.nano!.id]))[0]; assert.match((await page(`receipt-${card.id}`, await inside(p.nano!))).text, /Nano card<\/th><td class="n">− 500\.00/); const held = (await q('select id from payouts where member_id = $1 and held_before_paise > 0', [p.held!.id]))[0]; assert.match((await page(`receipt-${held.id}`, await inside(p.held!))).text, /\+ 3,000\.00/); assert.equal((await page(`receipt-${held.id}`)).status, 404); assert.equal((await page(`receipt-${held.id}`, new Browser())).status, 401);
  for (const bad of ['2027-13', 'x', '..%2Fx']) assert.equal((await page(bad)).status, 404); assert.equal((await page(past, new Browser())).status, 401); assert.equal((await page('welcome-letter', owner)).status, 403); const red = await person(p.kyc!, 'R'); assert.equal((await page('welcome-letter', await inside(red))).status, 409);
});
test('the money book: every amount agrees, for every member', async () => {
  const [x] = await q(`select (select coalesce(sum(amount_paise), 0)::bigint from ledger_entries) total, (select count(*)::int from (select j.id from ledger_journals j join ledger_entries e on e.journal_id = j.id group by 1 having sum(e.amount_paise) <> 0) x) unbalanced`); assert.deepEqual(x, { total: 0, unbalanced: 0 });
  const wrong = await q(`with owed as (select p.member_id, sum(p.net_paise) filter (where p.status in ('held', 'ready', 'sent', 'failed')) o from payouts p join payout_runs r on r.id = p.run_id and r.applied_at is not null group by 1), book as (select a.member_id, sum(e.amount_paise) b from ledger_accounts a join ledger_entries e on e.account_id = a.id where a.member_id is not null group by 1)
    select * from owed full join book using (member_id) where coalesce(o, 0) <> coalesce(b, 0)`); assert.deepEqual(wrong, []);
  const [c] = await q(`select (select sum(p.tds_paise) = (select sum(e.amount_paise) from ledger_entries e join ledger_accounts a on a.id = e.account_id and a.code = 'tds_payable') and sum(p.nano_fee_paise) = (select sum(e.amount_paise) from ledger_entries e join ledger_accounts a on a.id = e.account_id and a.code = 'nano_card_fees')
    and sum(p.net_paise) filter (where p.status = 'paid') = (select sum(e.amount_paise) from ledger_entries e join ledger_accounts a on a.id = e.account_id and a.code = 'bank') and sum(p.earned_paise) = -(select sum(e.amount_paise) from ledger_entries e join ledger_accounts a on a.id = e.account_id and a.code = 'commission_expense') from payouts p join payout_runs r on r.id = p.run_id and r.applied_at is not null) good`); assert.equal(c.good, true);
});
test('only members and the right staff', async () => {
  const none = new Browser(); for (const path of ['/api/member/kyc', '/api/member/payouts', '/api/admin/kyc', '/api/admin/payouts', `/api/admin/payouts/${run0}`]) refused(await none.get(path), 401, 'LOGIN_NEEDED'); for (const path of ['/api/admin/payouts', `/api/admin/payouts/${run0}`]) refused(await (await inside(p.a!)).get(path), 403, 'NOT_ALLOWED');
  for (const path of ['/api/member/kyc', '/api/member/payouts']) refused(await owner.get(path), 403, 'NOT_ALLOWED'); refused(await (await inside(p.a!)).get('/api/member/payouts?before=0'), 400, 'CHECK_DETAILS');
});
