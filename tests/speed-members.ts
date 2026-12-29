// Speed of the part 2 APIs with 10 lakh members. First: npm run test:load. Then: npm run test:member-speed -- --no-build view   (or: join, worker)
import { randomUUID } from 'node:crypto';
import { countTeams } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, part = process.argv[2] ?? 'view';
const N = (await q('select max(id) n from members'))[0].n as number, any = () => 1 + Math.floor(Math.random() * N);
await q('delete from request_counts');
/** Logs in without a password, straight in the test database. */
async function inside(loginId: number): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; }
const mail = `speed-${randomUUID()}@example.test`, [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', $1, 'x') returning id`, [mail]);
await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed', $2, $2, true)`, [l.id, mail]);
const admin = await inside(l.id), big = (await q(`select m.id, m.place_id, m.login_id from team_counts c join members m on m.place_id = c.place_id where m.type = 'green' order by c.left_members + c.right_members desc limit 1`))[0];
const leader = await inside(big.login_id), ids = (await q(`select id, login_id from members where type = 'green' and id > 1000 order by random() limit 200`)) as { id: number; login_id: number }[];
const crowd = await Promise.all(ids.map(async m => ({ ...m, b: await inside(m.login_id) }))), one = () => crowd[Math.floor(Math.random() * crowd.length)]!;
const [size] = await q('select last_pos - pos n from team_order where place_id = $1', [big.place_id]); console.log(`${N} members, biggest team ${size.n}`);
const inTeam = (await q('select m.id, m.member_code c, m.full_name n from team_order me join team_order o on o.pos between me.pos and me.last_pos join members m on m.place_id = o.place_id where me.place_id = $1 and o.pos % 997 = 0 limit 500', [big.place_id])) as { id: number; c: string; n: string }[], pick = () => inTeam[Math.floor(Math.random() * inTeam.length)]!;

const views: [string, number, () => Promise<any>][] = [
  ['Profile', 300, () => one().b.get('/api/member/profile')],
  ['My tree', 500, () => one().b.get('/api/member/tree')],
  ['Tree of someone deep in a huge team', 500, () => leader.get(`/api/member/tree?member=${pick().id}`)],
  ['Person in a huge team', 300, () => leader.get(`/api/member/team/${pick().id}`)],
  ['Link and next empty place', 300, () => leader.get('/api/member/add-options?side=L')],
  ['Team list of a huge team', 500, () => leader.get('/api/member/team')],
  ['Team list, only Red', 500, () => leader.get('/api/member/team?type=red')],
  ['Direct members', 500, () => one().b.get('/api/member/team?list=direct')],
  ['Search a huge team by ID', 500, () => leader.get(`/api/member/team?search=${pick().c}`)],
  ['Search a huge team by full name', 500, () => leader.get(`/api/member/team?search=${encodeURIComponent(pick().n)}`)],
  ['Search a huge team by common name', 500, () => leader.get('/api/member/team?search=patel')],
  ['Search a small team by common name', 500, () => one().b.get('/api/member/team?search=patel')],
  ['Search a name nobody has', 500, () => leader.get('/api/member/team?search=zzzzqq')],
  ['Admin: newest members', 500, () => admin.get('/api/admin/members')],
  ['Admin: only Orange', 500, () => admin.get('/api/admin/members?type=orange')],
  ['Admin: only blocked (very few)', 500, () => admin.get('/api/admin/members?status=blocked')],
  ['Admin: Green and pending (nobody)', 500, () => admin.get('/api/admin/members?type=green&status=pending')],
  ['Admin: search full name', 500, () => admin.get(`/api/admin/members?search=${encodeURIComponent(pick().n)}`)],
  ['Admin: search common name', 500, () => admin.get('/api/admin/members?search=patel')],
  ['Admin: member details', 300, () => admin.get(`/api/admin/members/${any()}`)],
  ['Admin: member tree', 500, () => admin.get(`/api/admin/members/${any()}/tree`)],
];
if (part === 'view') for (const people of [1, 50]) for (const [name, limit, work] of views) await measure(name, limit, people, people === 1 ? .4 : 1, work);

// The quick name search must give exactly the same people as a plain search in everyone.
if (part === 'view') {
  let pages = 0;
  for (const name of ['patel', 'zzzzqq', pick().n, pick().n.slice(0, -1)]) for (const type of ['', 'green']) {
    let before = N + 1;
    for (let page = 1; page <= 4; page++) {
      const right = (await q(`select id from members where full_name ilike $1 and ($2 = '' or type = $2) and id < $3 order by id desc limit 50`, [`%${name}%`, type, before])).map(r => r.id);
      const got = ok(await admin.get(`/api/admin/members?search=${encodeURIComponent(name)}&before=${before}${type && `&type=${type}`}`)).members.map((m: any) => m.id);
      if (JSON.stringify(got) !== JSON.stringify(right)) throw Error(`Wrong people for ${name}, page ${page}`);
      pages++; if (right.length < 50) break;
      before = page === 2 ? 5200 : right.at(-1);        // also near the oldest members
    }
  }
  console.log(`ok   Admin name search gives the right people on ${pages} pages`);
}
let k = Date.now() % 1e8; const L = (i: number) => String.fromCharCode(65 + Math.floor(i / 676) % 26, 65 + Math.floor(i / 26) % 26, 65 + i % 26);
const person = () => { k++; return { fullName: 'Speed Test', dateOfBirth: '1990-01-01', mobile: `8${String(k).padStart(9, '0')}`, pan: `${L(k)}P${String.fromCharCode(65 + Math.floor(k / 17576) % 26)}${String(k % 10000).padStart(4, '0')}${String.fromCharCode(65 + Math.floor(k / 3) % 26)}` }; };
if (part === 'join') {
  // Everybody pays at once, so the same link always has an empty place.
  await q(`create or replace function auto_pay_for_test() returns trigger language plpgsql as $$ begin new.type := 'orange'; new.orange_at := now(); new.upgrade_deadline := current_date; return new; end $$`);
  await q('create or replace trigger auto_pay before insert on members for each row execute function auto_pay_for_test()');
  try {
    const { code } = ok(await leader.get('/api/member/add-options?side=L')).link, open: Browser[] = [];
    for (const c of crowd) if (ok(await c.b.get('/api/member/add-options?side=R')).place) open.push(c.b);       // the other sides end in Red people
    const links = await Promise.all(open.slice(0, 100).map(async b => ok(await b.get('/api/member/add-options?side=R')).link.code as string));
    const join = (c: () => string) => async () => { const r = await new Browser().post('/api/join', { code: c(), requestId: randomUUID(), person: person(), agreed: true }); return r; };
    const cleaner = setInterval(() => void q('delete from request_counts'), 200);       // the hourly limits are tested in part2.test.ts
    await measure('Join with a link, one by one', 800, 1, 3, join(() => code));
    for (const people of [25, 50]) { await measure('Join, different links', 800, people, 4, join(() => links[Math.floor(Math.random() * links.length)]!)); await measure('Join, the SAME link', 800, people, 4, join(() => code)); }
    clearInterval(cleaner);
  } finally { await q('drop trigger auto_pay on members'); await q('drop function auto_pay_for_test()'); }
}
if (part === 'worker') for (const order of [false, true]) { const a = performance.now(), r = await countTeams(order); console.log(`Worker: count${order ? ' and number' : ''} the teams: ${((performance.now() - a) / 1000).toFixed(1)} s, ${r.places} places, ${r.changed} changed, memory ${Math.round(process.memoryUsage().rss / 1e6)} MB`); }
await db.end(); await pool.end();
