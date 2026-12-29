import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { blockExpiredReds, countTeams } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { connection } from '../src/server/limits.ts';
import { decrypt } from '../src/server/secret.ts';
import { Browser, db, ok, refused } from './client.ts';

const PW = 'Green-Mango-42', owner = new Browser(), OWNER = 'owner@example.test';
let n = 0, mobile = 9300000000, topB: Browser, topId = 0;
const letters = (i: number) => String.fromCharCode(65 + Math.floor(i / 676) % 26, 65 + Math.floor(i / 26) % 26, 65 + i % 26);
const newPan = () => `${letters(++n)}PZ${String(1000 + n % 9000)}K`;
const person = (extra = {}) => ({ fullName: 'Asha Patel', dateOfBirth: '1990-05-17', mobile: String(++mobile), pan: newPan(), ...extra });
const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
type Person = { b: Browser; id: number; code: string; password: string };

/** Logs in with the one-time password and sets an own password. */
async function enter(code: string, oneTime: string): Promise<Browser> {
  const b = new Browser(); assert.equal(ok(await b.login(code, oneTime, 'member')).mustChangePassword, true); ok(await b.post('/api/auth/password', { newPassword: PW })); return b;
}
const add = (by: Browser, parentId: number, side: string, extra = {}, more = {}) => by.post('/api/member/team', { requestId: randomUUID(), parentId, side, person: person(extra), agreed: true, ...more });
/** Payments come in part 4, so the tests change the type directly. */
const pay = (id: number, type: 'orange' | 'green' = 'green') => q(type === 'green' ? `update members set type = 'green', green_at = now(), status = 'active' where id = $1` : `update members set type = 'orange', orange_at = now(), upgrade_deadline = current_date + 29, status = 'active' where id = $1`, [id]);
async function join(by: Browser, parentId: number, side: string, type?: 'orange' | 'green', extra = {}): Promise<Person> {
  const r = ok(await add(by, parentId, side, extra)); if (type) await pay(r.member.id, type);
  return { b: await enter(r.member.code, r.oneTimePassword), id: r.member.id, code: r.member.code, password: r.oneTimePassword };
}
async function newAdmin(access: string[]) {
  const email = `staff${++n}@example.test`, made = ok(await owner.post('/api/admin/admins', { fullName: 'Staff Person', email, mobile: String(++mobile), access, password: PW }));
  const b = new Browser(); ok(await b.login(email, made.oneTimePassword)); ok(await b.post('/api/auth/password', { newPassword: PW })); return { b, id: made.admin.id as number, email };
}
const firstMember = (input: string) => spawnSync(process.execPath, ['scripts/create-first-member.ts'], { input, encoding: 'utf8', env: process.env });

before(async () => {
  if ((await owner.login(OWNER, PW)).status !== 200) { ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW })); }
  if (!(await q(`select 1 from plan_versions where status = 'active'`)).length) {
    assert.match(firstMember('Top Person\n1980-01-31\n9222222222\nABCPT1234K\n').stdout, /Joining has not started/);
    await q(`update plan_versions set orange_min_paise = 200000, week_closes_on = 7, red_valid_days = 15, orange_upgrade_days = 30, tds_bp = 200, effective_from = '2020-01-01'`); await q(`update plan_versions set status = 'active'`);
  }
  assert.match(firstMember('Top Person\n2020-01-31\n12\nABCCT1234K\n').stdout, /Nothing was saved[^]*18 or older[^]*mobile[^]*PAN/);
  const made = firstMember('Top Person\n1980-01-31\n9222222222\nabcpt1234k\n'); assert.equal(made.status, 0, made.stdout + made.stderr);
  topB = await enter(made.stdout.match(/ALM\d{7}/)![0], made.stdout.match(/One-time password: (\S+)/)![1]!);
  topId = (await q('select id from members'))[0].id;
  assert.match(firstMember('Top Person\n1980-01-31\n9222222222\nABCPT1234K\n').stdout, /already exists/);
});
after(async () => { await db.end(); await pool.end(); });

test('members see only their own profile, with the PAN hidden', async () => {
  const { profile } = ok(await topB.get('/api/member/profile'));
  assert.equal(profile.pan, 'XXXXXX234K'); assert.equal(profile.dateOfBirth, '1980-01-31'); assert.equal(profile.type, 'green'); assert.equal(profile.neededForGreenPaise, 0); assert.equal(profile.kycStatus, 'not_sent');
});
test('a new person starts as Red with an own ID and a one-time password', async () => {
  const r = ok(await add(topB, topId, 'L', { fullName: '  Suresh   Kumar ', pan: 'abcpq9999z' }));
  assert.match(r.member.code, /^ALM\d{7}$/); assert.equal(r.member.name, 'Suresh Kumar'); assert.equal(r.member.type, 'red'); assert.equal(r.member.parentName, 'Top Person');
  const b = await enter(r.member.code, r.oneTimePassword), { profile } = ok(await b.get('/api/member/profile'));
  assert.equal(profile.daysLeftToPay, 15); assert.equal(profile.status, 'pending'); assert.equal(profile.neededForGreenPaise, 899000); assert.equal(profile.neededForOrangePaise, 200000); assert.equal(profile.sponsorName, 'Top Person');
  const tree = ok(await topB.get('/api/member/tree')); assert.equal(tree.left.name, 'Suresh Kumar'); assert.equal(tree.right, null); assert.equal(tree.upId, null); assert.equal(tree.canAddBelow, true);
  // Red cannot add, and nobody can be placed below Red.
  refused(await add(b, r.member.id, 'L'), 403, 'PAY_FIRST'); refused(await b.get('/api/member/add-options?side=L'), 403, 'PAY_FIRST'); refused(await b.post('/api/member/team/check', { mobile: '9000000000' }), 403, 'PAY_FIRST');
  assert.equal(ok(await b.get('/api/member/tree')).canAddBelow, false);
  refused(await add(topB, r.member.id, 'L'), 409, 'PARENT_NOT_PAID'); assert.equal(ok(await topB.get('/api/member/add-options?side=L')).place, null);
  await pay(r.member.id, 'orange'); assert.equal(ok(await topB.get('/api/member/add-options?side=L')).place.parentId, r.member.id);
  ok(await b.get('/api/member/add-options?side=L')); assert.equal(ok(await b.get('/api/member/tree')).canAddBelow, true);
});
test('the PAN is saved only in locked form', async () => {
  const [m] = await q(`select m.*, members::text as all from members m join members on members.id = m.id where m.pan_last4 = '999Z'`);
  assert.ok(!m.all.includes('ABCPQ9999Z') && !m.pan_encrypted.toString('latin1').includes('ABCPQ')); assert.equal(decrypt(m.pan_encrypted), 'ABCPQ9999Z');
  const broken = Buffer.from(m.pan_encrypted); broken[broken.length - 1]! ^= 1; assert.throws(() => decrypt(broken));
});
test('wrong details are refused', async () => {
  const today = new Date().toISOString().slice(0, 10), young = `${Number(today.slice(0, 4)) - 17}${today.slice(4)}`;
  for (const bad of [{ fullName: 'A' }, { fullName: '<b>x</b>' }, { dateOfBirth: young }, { dateOfBirth: '1990-02-30' }, { dateOfBirth: '1800-01-01' }, { mobile: '1234567890' }, { mobile: '98765' }, { pan: 'ABCCD1234F' }, { pan: 'ABCDE12345' }, { email: 'a@b.in' }]) refused(await add(topB, topId, 'R', bad), 400, 'CHECK_DETAILS');
  for (const more of [{ side: 'X' }, { requestId: 'x' }, { parentId: -1 }, { sponsorId: 1 }, { type: 'green' }, { person: undefined }, { forMyself: true }]) refused(await add(topB, topId, 'R', {}, more), 400, 'CHECK_DETAILS');
  assert.equal(ok(await topB.get('/api/member/tree')).right, null);
});
test('a double tap makes only one member and gives the same password', async () => {
  const same = { requestId: randomUUID(), parentId: topId, side: 'R', person: person({ fullName: 'Ravi Shah' }), agreed: true };
  const all = (await Promise.all([1, 2, 3, 4, 5].map(() => topB.post('/api/member/team', same)))).map(ok);
  assert.equal(new Set(all.map(r => r.member.id + r.oneTimePassword)).size, 1); assert.equal((await q('select count(*)::int c from members where mobile = $1', [same.person.mobile]))[0].c, 1);
  refused(await topB.post('/api/member/team', { ...same, person: person() }), 409, 'REQUEST_USED');
  await enter(all[0].member.code, all[0].oneTimePassword); assert.equal(ok(await topB.post('/api/member/team', same)).oneTimePassword, null);   // already used, so not shown again
  await pay(all[0].member.id);
});
test('two people cannot take the same place, and the nearest place is offered', async () => {
  const right = ok(await topB.get('/api/member/tree')).right.id;
  const all = await Promise.all([1, 2, 3, 4].map(() => add(topB, right, 'L')));
  assert.deepEqual(all.map(r => r.status).sort(), [200, 409, 409, 409]);
  for (const r of all.filter(r => r.status === 409)) { assert.equal(r.code, 'PLACE_TAKEN'); assert.deepEqual([r.data.error.details.nearest.parentId, r.data.error.details.nearest.side], [right, 'R']); }
});
test('a member sees and changes nothing outside their own team', async () => {
  const { left, right } = ok(await topB.get('/api/member/tree'));
  const mine = await join(topB, left.id, 'L', 'green', { fullName: 'Komal Rao' }), below = await join(mine.b, mine.id, 'L', undefined, { fullName: 'Hetal Mehta' });
  for (const other of [topId, left.id, right.id, 99999999]) {
    refused(await mine.b.get(`/api/member/tree?member=${other}`), 404, 'NOT_FOUND'); refused(await mine.b.get(`/api/member/team/${other}`), 404, 'NOT_FOUND'); refused(await add(mine.b, other, 'R'), 404, 'NOT_FOUND');
  }
  const [r] = await q('select member_code c from members where id = $1', [right.id]);
  assert.deepEqual(ok(await mine.b.get(`/api/member/team?search=${r.c}`)).people, []); assert.equal(ok(await topB.get(`/api/member/team?search=${r.c.slice(3)}`)).people[0].id, right.id);
  const seen = ok(await mine.b.get(`/api/member/team/${below.id}`)).person; assert.equal(seen.side, 'L'); assert.equal(seen.isDirect, true); assert.match(seen.mobile, /^9/);
  const far = ok(await topB.get(`/api/member/team/${below.id}`)).person; assert.equal(far.mobile, null); assert.equal(far.sponsorName, 'Komal Rao');     // not the sponsor, so no mobile number
  assert.equal(ok(await mine.b.get(`/api/member/tree?member=${below.id}`)).upId, mine.id);
  for (const b of [owner, new Browser()]) for (const path of ['profile', 'tree', 'team', 'team?search=abc', 'add-options?side=L']) { const x = await b.get(`/api/member/${path}`); assert.ok([401, 403].includes(x.status), path); }
});
test('joining with a link: 40 people at once each get their own place', async () => {
  const boss = await join(topB, ...(await spot()), 'orange', { fullName: 'Link Owner' });
  const { link: { code, path } } = ok(await boss.b.get('/api/member/add-options?side=L')); assert.equal(path, `/join/${code}`);
  const shown = await new Browser().get(`/api/join/${code}`); assert.deepEqual(ok(shown), { inviterName: 'Link Owner', side: 'L' });
  for (const bad of [code.replace('L-', 'R-'), code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'), '1234567L-000000000000', 'x']) refused(await new Browser().get(`/api/join/${bad}`), 404, 'LINK_NOT_WORKING');
  const enterLink = (more = {}) => new Browser().post('/api/join', { code, requestId: randomUUID(), person: person(), agreed: true, ...more });
  const first = ok(await enterLink({ language: 'gu' })); assert.equal(first.member.parentName, 'Link Owner'); assert.equal(first.member.side, 'L'); assert.equal((await q('select language l from members where id = $1', [first.member.id]))[0].l, 'gu');
  refused(await enterLink(), 409, 'NO_PLACE');                    // the first person has not paid, so nobody fits below
  await q(`create function pg_temp.x() returns int language sql as 'select 1'`); await pay(first.member.id);
  await q(`create or replace function auto_pay_for_test() returns trigger language plpgsql as $$ begin new.type := 'orange'; new.orange_at := now(); new.upgrade_deadline := current_date; return new; end $$`);
  await q(`create trigger auto_pay before insert on members for each row execute function auto_pay_for_test()`);
  try {
    const all = await Promise.all(Array.from({ length: 40 }, () => enterLink())); all.forEach(ok);
    const spots = await q('select t.parent_id, t.side, t.depth from members m join tree_places t on t.id = m.place_id where m.id = any($1)', [all.map(r => r.data.member.id)]);
    assert.equal(new Set(spots.map(s => s.parent_id + s.side)).size, 40);
    const base = (await q('select depth d from tree_places where id = (select place_id from members where id = $1)', [first.member.id]))[0].d;
    assert.deepEqual([1, 2, 3, 4, 5].map(k => spots.filter(s => s.depth === base + k).length), [2, 4, 8, 16, 10]);    // every row is full before the next one starts
  } finally { await q('drop trigger auto_pay on members'); await q('drop function auto_pay_for_test()'); }
  const twice = { requestId: randomUUID(), person: person() }, both = await Promise.all([enterLink(twice), enterLink(twice)]); assert.equal(ok(both[0]!).member.id, ok(both[1]!).member.id);
  await q(`update members set status = 'blocked', blocked_reason = 'by_admin' where id = $1`, [boss.id]);
  refused(await enterLink(), 404, 'LINK_NOT_WORKING'); refused(await new Browser().get(`/api/join/${code}`), 404, 'LINK_NOT_WORKING');
  await q(`update members set status = 'active', blocked_reason = null where id = $1`, [boss.id]);
});
test('7 accounts for each PAN and mobile, even when 12 are tried at once', async () => {
  const pan = newPan(), phone = String(++mobile), host = await join(topB, ...(await spot()), 'green'); let at = host.id;
  const chain: number[] = [host.id]; for (let i = 0; i < 6; i++) { const p = ok(await add(host.b, at, 'L')).member.id; await pay(p); chain.push(p); at = p; }
  const spots = [...chain.map(id => [id, 'R'] as const), [at, 'L'] as const]; for (let i = 0; i < 4; i++) { const p = ok(await add(host.b, chain[i]!, 'R')).member.id; await pay(p); spots.push([p, 'L'], [p, 'R']); }
  const free = spots.filter(([id, s]) => !(chain.indexOf(id) >= 0 && chain.indexOf(id) < 4 && s === 'R')).slice(0, 12);
  const byPan = await Promise.all(free.map(([id, s]) => add(host.b, id, s, { pan }))); assert.equal(byPan.filter(r => r.status === 200).length, 7); assert.ok(byPan.filter(r => r.status !== 200).every(r => r.code === 'PAN_FULL'));
  refused(await host.b.post('/api/member/team/check', { pan: pan.toLowerCase() }), 409, 'PAN_FULL'); ok(await host.b.post('/api/member/team/check', { pan: newPan(), mobile: phone })); refused(await host.b.post('/api/member/team/check', {}), 400, 'CHECK_DETAILS');
  await q('update members set mobile = $1 where pan_hash = (select pan_hash from members where id = $2)', [phone, byPan.find(r => r.status === 200)!.data.member.id]);
  refused(await host.b.post('/api/member/team/check', { mobile: phone }), 409, 'MOBILE_FULL'); refused(await add(topB, ...(await spot()), { mobile: phone }), 409, 'MOBILE_FULL');
});
const spot = async (): Promise<[number, string]> => { const { place } = ok(await topB.get('/api/member/add-options?side=R')); return [place.parentId, place.side]; };
test('another account for myself uses my saved details', async () => {
  const me = await join(topB, ...(await spot()), 'orange', { fullName: 'Joseph Nair' });
  const r = ok(await me.b.post('/api/member/team', { requestId: randomUUID(), parentId: me.id, side: 'R', forMyself: true, agreed: true })); assert.equal((await q('select agreed_by from members where id = $1', [r.member.id]))[0].agreed_by, 'self'); assert.equal(r.member.name, 'Joseph Nair'); assert.notEqual(r.member.code, me.code);
  const [x] = await q('select a.pan_hash = b.pan_hash and a.mobile = b.mobile and a.date_of_birth = b.date_of_birth same, b.type from members a, members b where a.id = $1 and b.id = $2', [me.id, r.member.id]); assert.deepEqual(x, { same: true, type: 'red' });
});
test('nobody is added without the tick "I agree", and it is saved who ticked it', async () => {
  const boss = await join(topB, ...(await spot()), 'green'), { code } = ok(await boss.b.get('/api/member/add-options?side=R')).link, count = async () => (await q('select count(*)::int c from members'))[0].c as number, before = await count();
  for (const agreed of [undefined, false, 'true', 1, null]) {
    const byLink = await new Browser().post('/api/join', { code, requestId: randomUUID(), person: person(), agreed }), bySponsor = await add(boss.b, boss.id, 'L', {}, { agreed });
    for (const r of [byLink, bySponsor]) { refused(r, 400, 'CHECK_DETAILS'); assert.deepEqual(r.data.error.details.fields, [{ field: 'agreed', message: 'Please read the rules and tick the box.' }]); }
  }
  assert.equal(await count(), before);
  const self = ok(await new Browser().post('/api/join', { code, requestId: randomUUID(), person: person(), agreed: true })).member.id, other = ok(await add(boss.b, boss.id, 'L')).member.id;
  for (const [id, by] of [[self, 'self'], [other, 'sponsor'], [topId, null]]) { const { member } = ok(await owner.get(`/api/admin/members/${id}`)); assert.equal(member.agreedBy, by); assert.equal(member.agreedAt === null, by === null); if (by) assert.ok(Math.abs(Date.now() - Date.parse(member.agreedAt)) < 60_000); }
});
test('counts, team list and search match a slow count of the tree', async () => {
  await countTeams(true);
  const wrong = await q(`with recursive d as (select id top, id, null::bpchar side from tree_places union all select d.top, t.id, coalesce(d.side, t.side) from d join tree_places t on t.parent_id = d.id),
      x as (select top, count(m.id) filter (where d.side = 'L') l, count(m.id) filter (where d.side = 'R') r, count(m.id) filter (where d.side = 'L' and m.type = 'green') lg, count(m.id) filter (where d.side = 'R' and m.type = 'green') rg from d left join members m on m.place_id = d.id group by top)
    select * from x join team_counts c on c.place_id = x.top where (l, r, lg, rg) is distinct from (left_members, right_members, left_greens, right_greens)`); assert.deepEqual(wrong, []);
  assert.equal((await countTeams(true)).changed, 0);
  const walk = async (path: string) => { const all: any[] = []; let next: number | null = null; do { const r: any = ok(await topB.get(path + (next ? `&after=${next}` : ''))); assert.ok(r.people.length <= 50); all.push(...r.people); next = r.next; } while (next); return all; };
  const total = (await q('select count(*)::int c from members where place_id is not null'))[0].c - 1; assert.ok(total > 60);
  const all = await walk('/api/member/team?list=all'); assert.equal(all.length, total); assert.equal(new Set(all.map(p => p.id)).size, total); assert.ok(!all.some(p => p.id === topId));
  const L = await walk('/api/member/team?side=L'), R = await walk('/api/member/team?side=R'), tree = ok(await topB.get('/api/member/tree')); assert.equal(L.length, tree.person.left.members); assert.equal(R.length, tree.person.right.members); assert.equal(L.length + R.length, total);
  assert.equal((await walk('/api/member/team?type=red')).length, all.filter(p => p.type === 'red').length);
  const direct = await walk('/api/member/team?list=direct'); assert.equal(direct.length, (await q('select count(*)::int c from members where sponsor_id = $1 and place_id is not null', [topId]))[0].c); assert.ok(direct.every(p => p.isDirect));
  refused(await topB.get('/api/member/team?list=direct&side=L'), 400, 'CHECK_DETAILS'); refused(await topB.get('/api/member/team?after=999999'), 400, 'WRONG_PAGE');
  assert.equal(ok(await topB.get('/api/member/team?search=hetal')).people[0].name, 'Hetal Mehta'); assert.deepEqual(ok(await topB.get('/api/member/team?search=%25%25%25')).people, []); refused(await topB.get('/api/member/team?search=ab'), 400, 'CHECK_DETAILS');
  const [r] = await q(`select member_code c from members where full_name = 'Komal Rao'`), komal = new Browser(); ok(await komal.login(r.c, PW, 'member'));
  assert.deepEqual(ok(await komal.get('/api/member/team')).people.map((p: any) => p.name), ['Hetal Mehta']); assert.deepEqual(ok(await komal.get('/api/member/team?search=ravi')).people, []);
});
test('a Red person who does not pay in time is blocked, and the place can be used again', async () => {
  const boss = await join(topB, ...(await spot()), 'green'), late = await join(boss.b, boss.id, 'L'), today = await join(boss.b, boss.id, 'R');
  await q(`update members set red_expires_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = $1`, [late.id]); await q(`update members set red_expires_on = (now() at time zone 'Asia/Kolkata')::date where id = $1`, [today.id]);
  assert.equal(await blockExpiredReds(), 1); assert.equal(await blockExpiredReds(), 0); ok(await today.b.get('/api/auth/me'));       // the last day still counts
  refused(await late.b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login(late.code, PW, 'member'), 403, 'ACCOUNT_BLOCKED');
  assert.equal(ok(await boss.b.get('/api/member/tree')).left, null); assert.deepEqual(ok(await boss.b.get('/api/member/add-options?side=L')).place.parentId, boss.id);
  refused(await owner.patch(`/api/admin/members/${late.id}/status`, { blocked: false, reason: 'asked' }), 409, 'PLACE_EXPIRED'); refused(await owner.get(`/api/admin/members/${late.id}/tree`), 404, 'NOT_FOUND');
  assert.equal(ok(await owner.get(`/api/admin/members/${late.id}`)).member.blockedReason, 'red_expired');
  const next = ok(await add(boss.b, boss.id, 'L')).member; assert.notEqual(next.code, late.code); assert.equal(ok(await boss.b.get('/api/member/tree')).left.id, next.id);
});
test('each admin permission opens only its own work', async () => {
  const some = (await q('select id from members where id <> $1 limit 1', [topId]))[0].id, at = `/api/admin/members/${some}`, reason = 'Checked by phone';
  const work: [string, string, string, unknown][] = [['members:edit', 'PATCH', `${at}/status`, { blocked: false, reason }], ['members:reset_password', 'POST', `${at}/one-time-password`, { password: 'x', reason }],
    ['members:correct_profile', 'PATCH', `${at}/profile`, { changes: { fullName: 'New Name' }, reason, proofFileId: 1 }], ['members:switch_login', 'POST', `${at}/switch-login`, undefined]];
  const none = await newAdmin(['products:view']); for (const p of ['', `/${some}`, `/${some}/tree`]) refused(await none.b.get('/api/admin/members' + p), 403, 'NOT_ALLOWED');
  for (const [allowed] of work) { const { b } = await newAdmin([allowed]); ok(await b.get('/api/admin/members')); ok(await b.get(at)); ok(await b.get(`${at}/tree`)); for (const [permission, method, path, body] of work) if (permission !== allowed) refused(await b.send(method, path, body), 403, 'NOT_ALLOWED'); }
  for (const [, method, path, body] of work) refused(await topB.send(method, path, body), 403, 'NOT_ALLOWED'); refused(await topB.get('/api/admin/members'), 403, 'NOT_ALLOWED');
});
test('admin member list: search, filters and pages', async () => {
  const [m] = await q(`select id, member_code c, mobile from members where full_name = 'Komal Rao'`), find = async (s: string) => ok(await owner.get('/api/admin/members?' + s)).members;
  for (const s of [m.c, m.c.slice(3), m.c.toLowerCase(), m.mobile, 'komal']) assert.equal((await find('search=' + s))[0].id, m.id, s);
  assert.deepEqual(await find('search=%25_%25'), []); refused(await owner.get('/api/admin/members?search=ab'), 400, 'CHECK_DETAILS'); assert.ok((await find('type=red&status=pending')).every((x: any) => x.type === 'red' && x.status === 'pending'));
  let before = '', seen = 0; for (;;) { const r = ok(await owner.get(`/api/admin/members?x=1${before}`)); seen += r.members.length; if (!r.next) break; before = `&before=${r.next}`; } assert.equal(seen, (await q('select count(*)::int c from members'))[0].c);
  const { member } = ok(await owner.get(`/api/admin/members/${m.id}`)); assert.match(member.pan, /^XXXXXX...[A-Z]$/); assert.equal(member.sponsorName, 'Top Person'); assert.equal(member.side, 'L'); assert.equal(member.left.members, 1); assert.ok(!JSON.stringify(member).match(/hash|encrypted/i));
  assert.equal(ok(await owner.get(`/api/admin/members/${m.id}/tree`)).upId, member.parentId); refused(await owner.get('/api/admin/members/99999999'), 404, 'NOT_FOUND');
});
test('blocking logs the member out and is written down; the team below stays', async () => {
  const m = await join(topB, ...(await spot()), 'green'), below = await join(m.b, m.id, 'L'), at = `/api/admin/members/${m.id}/status`;
  refused(await owner.patch(at, { blocked: true }), 400, 'CHECK_DETAILS'); assert.equal(ok(await owner.patch(at, { blocked: true, reason: 'Wrong papers' })).member.status, 'blocked');
  refused(await m.b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); ok(await below.b.get('/api/auth/me')); assert.equal(ok(await topB.get(`/api/member/tree?member=${m.id}`)).left.id, below.id);
  refused(await owner.post(`/api/admin/members/${m.id}/switch-login`), 409, 'MEMBER_BLOCKED');
  assert.equal(ok(await owner.patch(at, { blocked: false, reason: 'Papers are fine' })).member.status, 'active'); ok(await new Browser().login(m.code, PW, 'member'));
  assert.deepEqual((await q(`select action, reason from audit_log where entity = 'member' and entity_id = $1 and action like 'member_%blocked' order by id`, [String(m.id)])).map(r => [r.action, r.reason]), [['member_blocked', 'Wrong papers'], ['member_unblocked', 'Papers are fine']]);
});
test('switch login is view only, is written down, and brings the admin back', async () => {
  const { b, id, email } = await newAdmin(['members:switch_login']), m = await join(topB, ...(await spot()), 'green'), [fresh] = await q(`select m.id from members m join logins l on l.id = m.login_id where l.must_change_password and m.place_id is not null limit 1`);
  ok(await b.post(`/api/admin/members/${m.id}/switch-login`)); const me = ok(await b.get('/api/auth/me')); assert.equal(me.loginName, m.code.toLowerCase()); assert.equal(me.openedByAdmin, true);
  ok(await b.get('/api/member/profile')); refused(await b.get('/api/admin/members'), 403, 'NOT_ALLOWED');
  refused(await add(b, m.id, 'L'), 403, 'VIEW_ONLY'); refused(await b.post('/api/member/team/check', { mobile: '9000000000' }), 403, 'VIEW_ONLY'); refused(await b.post('/api/auth/password', { newPassword: 'Other-Pass-991' }), 403, 'VIEW_ONLY');
  assert.equal(ok(await b.post('/api/auth/logout')).backToAdmin, true); ok(await b.get('/api/admin/members')); ok(await m.b.get('/api/auth/me'));
  ok(await b.post(`/api/admin/members/${fresh.id}/switch-login`)); ok(await b.get('/api/member/profile'));                             // works even before the member's first login
  assert.equal((await q(`select count(*)::int c from audit_log where action = 'switch_login' and admin_id = $1`, [id]))[0].c, 2);
  ok(await owner.put(`/api/admin/admins/${id}/access`, { access: [], password: PW })); refused(await b.get('/api/member/profile'), 401, 'LOGIN_NEEDED');   // taking the permission away closes it at once
  ok(await b.login(email, PW)); refused(await b.post(`/api/admin/members/${m.id}/switch-login`), 403, 'NOT_ALLOWED');
});
test('staff give a member a one-time password after checking who it is', async () => {
  const { b } = await newAdmin(['members:reset_password']), m = await join(topB, ...(await spot())), at = `/api/admin/members/${m.id}/one-time-password`;
  refused(await b.post(at, { password: 'wrong', reason: 'Called back' }), 403, 'WRONG_PASSWORD'); refused(await b.post(at, { password: PW }), 400, 'CHECK_DETAILS');
  const { oneTimePassword } = ok(await b.post(at, { password: PW, reason: 'Called back, date of birth matches' }));
  refused(await m.b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login(m.code, PW, 'member'), 401, 'WRONG_LOGIN'); await enter(m.code, oneTimePassword);
});
test('a profile is corrected only with a reason and an own proof', async () => {
  const { b, id } = await newAdmin(['members:correct_profile']), m = await join(topB, ...(await spot()), 'orange'), at = `/api/admin/members/${m.id}/profile`, pan = newPan(), reason = 'Name printed wrong';
  const file = async (admin: number | null, purpose = 'proof') => (await q(`insert into files (storage_key, purpose, is_private, mime_type, size_bytes, uploaded_by) values (gen_random_uuid()::text, $2, true, 'image/jpeg', 100, (select login_id from admins where id = $1)) returning id`, [admin, purpose]))[0].id;
  const proofFileId = await file(id), changes = { fullName: 'Correct Name', pan, email: 'New@Example.test' };
  refused(await b.patch(at, { changes, reason }), 400, 'CHECK_DETAILS'); refused(await b.patch(at, { changes, proofFileId }), 400, 'CHECK_DETAILS');
  for (const other of [99999, await file(1), await file(null), await file(id, 'kyc')]) refused(await b.patch(at, { changes, reason, proofFileId: other }), 400, 'PROOF_NEEDED');
  for (const bad of [{ type: 'green' }, { memberCode: 'ALM1111111' }, { mobile: '1' }]) refused(await b.patch(at, { changes: bad, reason, proofFileId }), 400, 'CHECK_DETAILS');
  const { member } = ok(await b.patch(at, { changes, reason, proofFileId })); assert.equal(member.name, 'Correct Name'); assert.equal(member.pan, `XXXXXX${pan.slice(-4)}`); assert.equal(member.email, 'new@example.test');
  refused(await b.patch(at, { changes, reason, proofFileId }), 400, 'NOTHING_TO_CHANGE'); assert.equal(ok(await m.b.get('/api/member/profile')).profile.name, 'Correct Name');
  const [log] = await q(`select *, audit_log::text t from audit_log where action = 'profile_corrected' and entity_id = $1`, [String(m.id)]); assert.equal(Number(log.proof_file_id), proofFileId * 1); assert.equal(log.new_values.pan, `XXXXXX${pan.slice(-4)}`); assert.equal(log.old_values.fullName, 'Asha Patel'); assert.ok(!log.t.includes(pan));
  const full = (await q('select mobile from members group by mobile having count(*) >= 7 limit 1'))[0].mobile; refused(await b.patch(at, { changes: { mobile: full }, reason, proofFileId }), 409, 'MOBILE_FULL');
});
test('a pincode gives the city, state and areas', async () => {
  await q(`insert into pincodes values ('380001', 'Lal Darwaja', 'Ahmedabad', '24'), ('380001', 'Bhadra', 'Ahmedabad', '24') on conflict do nothing`); const b = new Browser();
  assert.deepEqual(ok(await b.get('/api/pincodes/380001')), { pincode: '380001', city: 'Ahmedabad', stateCode: '24', state: 'Gujarat', areas: ['Bhadra', 'Lal Darwaja'] });
  refused(await b.get('/api/pincodes/999999'), 404, 'NOT_FOUND'); refused(await b.get('/api/pincodes/38x'), 400, 'CHECK_DETAILS');
});
test('too many joinings from one connection are slowed down', async () => {
  assert.equal(connection('2401:4900:1:2:a:b:c:d'), '2401:4900:1:2'); assert.equal(connection('2401:4900::5'), '2401:4900:0:0'); assert.equal(connection('49.36.1.2'), '49.36.1.2');
  const send = (ip: string) => new Browser().send('POST', '/api/join', { code: 'x', requestId: randomUUID(), person: person(), agreed: true }, { 'x-forwarded-for': `1.1.1.1, ${ip}` });
  const all = await Promise.all(Array.from({ length: 105 }, () => send('49.36.7.7'))); assert.equal(all.filter(r => r.code === 'LINK_NOT_WORKING').length, 100); assert.equal(all.filter(r => r.code === 'TOO_MANY_TRIES').length, 5); refused(await send('49.36.7.8'), 404, 'LINK_NOT_WORKING');
});
test('the activity log and answers never hold a PAN or password', async () => {
  const pans = (await q('select pan_encrypted p from members')).map(r => decrypt(r.p)); const logs = (await q('select audit_log::text t from audit_log')).map(r => r.t).join('\n');
  assert.ok(!pans.some(p => logs.includes(p))); assert.ok(!logs.includes(PW));
  assert.deepEqual(await q('select id from tree_places t where parent_id is not null and not exists (select 1 from tree_places p where p.id = t.parent_id)'), []);
});
