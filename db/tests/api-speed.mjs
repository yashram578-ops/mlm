// Measures the heaviest database requests on the filled TEST database (run load.mjs first).
// Run: node --env-file=.env db/tests/api-speed.mjs [people at the same time] [seconds]
import pg from 'pg';
const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== '/almighty_test' || new URL(url).hostname !== 'localhost') throw Error('only the local almighty_test database');
const people = Number(process.argv[2] ?? 0), seconds = Number(process.argv[3] ?? 10);
const pool = new pg.Pool({ connectionString: url, max: 20, options: '-c statement_timeout=20000' });
const N = Number((await pool.query('select max(id) n from members')).rows[0].n), any = () => 1 + Math.floor(Math.random() * N);
const big = (await pool.query('select place_id from team_counts order by left_members+right_members desc offset 3 limit 1')).rows[0].place_id;
const pct = (a, p) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

const list = `select m.id,m.member_code,m.full_name,m.type from`;
const { pos: bp, last_pos: be } = (await pool.query('select pos,last_pos from team_order where place_id=$1', [big])).rows[0];
const Q = {
  'Login: find the account': () => [`select id,password_hash from logins where kind='member' and login_name=$1`, ['alm' + String(any()).padStart(7, '0')]],
  'Member home: this month\'s income': () => [`select kind,sum(amount_paise) from incomes where member_id=$1 and not is_void group by kind`, [any()]],
  'My tree: 3 levels with counts': () => [`with recursive d as(select id,parent_id,side,1 lv from tree_places where id=$1 union all select t.id,t.parent_id,t.side,lv+1 from tree_places t join d on t.parent_id=d.id where lv<3) select d.*,m.full_name,m.type,c.left_members,c.right_members from d left join members m on m.place_id=d.id left join team_counts c on c.place_id=d.id`, [any()]],
  'Is this person in my team?': () => [`select is_in_team($1,$2)`, [big, any()]],
  'Nearest empty place on one side': () => [`with recursive d as(select t.id,1 lv from tree_places t where parent_id=$1 and side='L' union all select t.id,lv+1 from tree_places t join d on t.parent_id=d.id where lv<40) select d.id from d join members m on m.place_id=d.id and m.type<>'red' where (select count(*) from tree_places c where c.parent_id=d.id)<2 limit 1`, [big]],
  'My orders: latest 20': () => [`select id,order_no,status,total_paise from orders where member_id=$1 order by id desc limit 20`, [any()]],
  'My payouts: latest 20': () => [`select * from payouts where member_id=$1 order by id desc limit 20`, [any()]],
  'My direct members: 50': () => [`${list} members m where sponsor_id=$1 order by id limit 50`, [any()]],
  'My team list: first 50 (huge team)': () => [`${list} team_order o join members m on m.place_id=o.place_id where o.pos>$1 and o.pos<=$2 order by o.pos limit 50`, [bp, be]],
  'My team list: only Red, page 100': () => [`${list} team_order o join members m on m.place_id=o.place_id where o.pos>$1 and o.pos<=$2 and m.type='red' order by o.pos limit 50`, [bp + Math.floor((be - bp) / 13), be]],
  'Admin: member search by name': () => [`${list} members m where full_name ilike $1 order by id desc limit 50`, ['%hetal nair ' + (any() % 997) + '%']],
  'Admin: member list, Orange only': () => [`${list} members m where type='orange' and status='active' order by id desc limit 50`, []],
  'Admin: count of members by type': () => [`select type,status,count(*) from members group by 1,2`, []],
  'Admin: orders waiting, latest 50': () => [`select id,order_no,status from orders where kind='member' and status='confirmed' order by id desc limit 50`, []],
  'Admin: sales total of this month': () => [`select kind,sum(total_paise) from orders where paid_at is not null and created_at>now()-interval '30 days' group by kind`, []],
  'Admin: one payout run, first 50': () => [`select * from payouts where run_id=$1 order by member_id limit 50`, [1 + any() % 52]],
};
if (!people) {
  console.log('members', N, '| huge team of', (await pool.query('select left_members+right_members n from team_counts where place_id=$1', [big])).rows[0].n);
  for (const [name, f] of Object.entries(Q)) { const t = []; let err = '';
    const until = performance.now() + 2500;
    for (let i = 0; i < 40 && (i < 2 || performance.now() < until); i++) { const [s, p] = f(), a = performance.now(); try { await pool.query(s, p); } catch (e) { err = e.message; break; } t.push(performance.now() - a); }
    console.log(name.padEnd(40), err || `usual ${pct(t, .5).toFixed(1)} ms | slow ${pct(t, .95).toFixed(1)} ms`); }
} else {
  const mix = ['Login: find the account', 'Member home: this month\'s income', 'My tree: 3 levels with counts', 'My orders: latest 20', 'My payouts: latest 20', 'My direct members: 50', 'Is this person in my team?', 'My team list: first 50 (huge team)', 'Admin: member search by name'];
  const t = []; let bad = 0; const end = performance.now() + seconds * 1000;
  await Promise.all(Array.from({ length: people }, async () => { while (performance.now() < end) { const [s, p] = Q[mix[Math.floor(Math.random() * mix.length)]](), a = performance.now(); try { await pool.query(s, p); t.push(performance.now() - a); } catch { bad++; } } }));
  console.log(`${people} people without a pause, ${seconds} s: ${Math.round(t.length / seconds)} requests per second | usual ${pct(t, .5).toFixed(0)} ms | slow (95%) ${pct(t, .95).toFixed(0)} ms | worst ${pct(t, 1).toFixed(0)} ms | errors ${bad}`);
}
await pool.end();
