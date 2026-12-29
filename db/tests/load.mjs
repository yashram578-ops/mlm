// Fills the TEST database with made-up data for speed tests. It empties that database first.
// Run: node --env-file=.env db/tests/load.mjs 1000000
import pg from 'pg'; import fs from 'node:fs';
const url = process.env.TEST_DATABASE_URL, N = Number(process.argv[2] ?? 1000000);
if (!url || new URL(url).pathname !== '/almighty_test' || new URL(url).hostname !== 'localhost') throw Error('only the local almighty_test database');
const T0 = performance.now(), say = t => console.log(t.padEnd(34), ((performance.now() - T0) / 1000).toFixed(1) + ' s');
const pool = new pg.Pool({ connectionString: url, max: 5, options: '-c synchronous_commit=off' });
const run = (s, p) => pool.query(s, p), file = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
await run('drop schema public cascade; create schema public'); await run(file('schema.sql')); await run(file('seed.sql'));
// Bulk loading only: links between tables and joining checks are switched off here, and switched on again at the end.
const links = (await run(`select conrelid::regclass::text t, conname c, pg_get_constraintdef(oid) d from pg_constraint where contype='f' and connamespace='public'::regnamespace`)).rows;
await run(`do $$ declare r record; begin
  for r in select conrelid::regclass t, conname c from pg_constraint where contype='f' and connamespace='public'::regnamespace loop execute format('alter table %s drop constraint %I', r.t, r.c); end loop;
  for r in select distinct tgrelid::regclass t from pg_trigger where not tgisinternal loop execute format('alter table %s disable trigger user', r.t); end loop; end $$`);

// A random tree: a new person joins under a random earlier person who has a free side.
let seed = 7; const rnd = n => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
const par = new Int32Array(N + 1), side = new Uint8Array(N + 1), used = new Uint8Array(N + 1);
for (let i = 2; i <= N; i++) { let p, s; do { p = 1 + rnd(i - 1); s = rnd(2); } while (used[p] >> s & 1); used[p] |= 1 << s; par[i] = p; side[i] = s; }
const L = new Int32Array(N + 1), R = new Int32Array(N + 1);
for (let i = N; i > 1; i--) { const n = 1 + L[i] + R[i]; if (side[i]) R[par[i]] += n; else L[par[i]] += n; }
// Red people have nobody below them. For every place: how deep it is, and how deep its nearest empty place is (0 = none).
const isRed = i => i % 10 === 9 && !used[i], depth = new Int32Array(N + 1), open = new Int32Array(N + 1), childOpen = [new Int32Array(N + 1), new Int32Array(N + 1)];
for (let i = 2; i <= N; i++) depth[i] = depth[par[i]] + 1;
for (let i = N; i > 0; i--) {
  const sides = [0, 1].map(s => used[i] >> s & 1 ? childOpen[s][i] : depth[i] + 1).filter(Boolean);
  open[i] = isRed(i) || !sides.length ? 0 : Math.min(...sides); if (i > 1) childOpen[side[i]][par[i]] = open[i];
}
say('tree made');
const batches = async (sql, row) => { const B = 50000, jobs = []; for (let a = 1; a <= N; a += B) jobs.push(a);
  await Promise.all([0, 1].map(async () => { while (jobs.length) { const a = jobs.shift(), c = row(1).map(() => []); for (let i = a; i < a + B && i <= N; i++) row(i).forEach((v, k) => c[k].push(v)); await run(sql, c); } })); };
const placesReady = batches(`insert into tree_places(id,parent_id,side,depth,open_depth) overriding system value select * from unnest($1::bigint[],$2::bigint[],$3::text[],$4::int[],$5::int[])`, i => [i, par[i] || null, par[i] ? 'LR'[side[i]] : null, depth[i], open[i] || null]).then(() => say('places'));
await Promise.all([
  placesReady,
  run(`insert into logins(id,kind,login_name,password_hash) overriding system value select g,'member','alm'||lpad(g::text,7,'0'),'x' from generate_series(1,$1::int) g`, [N]).then(() => say('logins')),
  placesReady.then(() => run(`insert into members(id,member_code,login_id,sponsor_id,place_id,full_name,date_of_birth,mobile,pan_hash,pan_encrypted,pan_last4,type,status,red_expires_on,orange_at,upgrade_deadline,green_at)
    overriding system value select g,'ALM'||lpad(g::text,7,'0'),g,case when g>1 then greatest(1,g/3) end,g,
    (array['Ravi','Meena','Suresh','Kavita','Anil','Farida','Joseph','Pooja','Deepak','Imran','Hetal','Jignesh','Komal','Vikram','Asha','Rahul','Nisha','Manoj','Sunita','Arjun'])[1+(g*7)%20]||' '||
    (array['Patel','Shah','Kumar','Singh','Joshi','Mehta','Desai','Khan','Fernandes','Rao','Verma','Gupta','Trivedi','Solanki','Parmar','Chauhan','Nair','Reddy','Das','Yadav'])[1+(g/20)%20]||' '||(g%997),
    '1990-01-01','9'||lpad(g::text,9,'0'),sha256(g::text::bytea),'\\x00','1234',
    k,case when k='red' then 'pending' else 'active' end,'2027-01-31',
    case when k='orange' then now() end,case when k='orange' then date '2027-01-31' end,case when k='green' then now() end
    from (select g::int,case when g%10=9 and not exists(select 1 from tree_places c where c.parent_id=g) then 'red' when g%10>6 then 'orange' else 'green' end k from generate_series(1,$1::int) g) x`, [N])).then(() => say('members')),
  run(`insert into orders(id,order_no,kind,member_id,purpose,price_type,status,items_paise,dp_value_paise,ship_to,paid_at,created_at)
    overriding system value select g,'O'||g,'member',1+(g::bigint*7919)%$1::int,'repurchase','DP',case when g%50=0 then 'confirmed' else 'delivered' end,100000,80000,'{}',now(),now()-($1::int-g)*interval '20 seconds',
    case when g%50=0 then null else 1 end from generate_series(1,$1::int) g`.replace(',\n    case when g%50=0 then null else 1 end', '').replace("'delivered' end", "'processing' end"), [N]).then(() => say('orders')),
  // 7 of 10 members have approved KYC, and some more wait for an admin. The photos are not real.
  run(`insert into kyc_requests(member_id,status,aadhaar_encrypted,aadhaar_last4,bank_holder,bank_name,bank_account_encrypted,bank_account_last4,bank_account_hash,ifsc,pan_file_id,aadhaar_front_file_id,aadhaar_back_file_id,passbook_file_id,nominee_name,nominee_relation,reviewed_by,reviewed_at)
    select g,case when g%10<7 then 'approved' else 'pending' end,'\\x00','1111','Test Person','Test Bank','\\x00','2222',sha256(('b'||g)::bytea),'SBIN0001234',1,2,3,4,'Asha','mother',case when g%10<7 then 1 end,case when g%10<7 then now() end from generate_series(1,$1::int) g where g%10<7 or g%200=8`, [N]).then(() => say('kyc')),
  (async () => {
    await run(`insert into periods(kind,starts_on,ends_on) select 'week',date '2027-01-04'+7*g,date '2027-01-10'+7*g from generate_series(0,51) g`);
    await run(`insert into payout_runs(period_id,plan_version_id) select id,1 from periods`);
    await run(`insert into incomes(run_id,member_id,kind,income_key,amount_paise,reason) select 1+g%52,1+(g::bigint*104729)%$1::int,case when g%3=0 then 'sponsor' else 'pair' end,'k'||g,50000,'{}' from generate_series(1,$1::int) g`, [N]); say('incomes');
    await run(`insert into payouts(run_id,member_id,earned_paise,status,hold_reason) select 1+g%52,1+(g::bigint*104729)%$1::int,50000,'held','kyc' from generate_series(1,$1::int) g on conflict do nothing`, [N]); say('payouts');
  })(),
]);
await batches(`insert into team_counts(place_id,left_members,right_members) select * from unnest($1::bigint[],$2::int[],$3::int[])`, i => [i, L[i], R[i]]); say('team counts');
const pos = new Int32Array(N + 1); pos[1] = 1; for (let i = 2; i <= N; i++) pos[i] = pos[par[i]] + 1 + (side[i] ? L[par[i]] : 0);
await batches(`insert into team_order(place_id,pos,last_pos) select * from unnest($1::bigint[],$2::int[],$3::int[])`, i => [i, pos[i], pos[i] + L[i] + R[i]]); say('team order');
for (const t of ['tree_places', 'logins', 'members', 'orders']) await run(`select setval(pg_get_serial_sequence('${t}','id'),${N})`);
await run(`do $$ declare r record; begin for r in select distinct tgrelid::regclass t from pg_trigger where not tgisinternal loop execute format('alter table %s enable trigger user', r.t); end loop; end $$`);
for (const l of links) await run(`alter table ${l.t} add constraint ${l.c} ${l.d} not valid`);      // checks every new record from now on
await run(`update plan_versions set orange_min_paise=200000,week_closes_on=7,red_valid_days=15,orange_upgrade_days=30,tds_bp=200,effective_from='2020-01-01'`); await run(`update plan_versions set status='active'`);
await run('vacuum analyze'); say('ready');
console.log((await run('select pg_size_pretty(pg_database_size(current_database())) s')).rows[0].s);
await pool.end();
