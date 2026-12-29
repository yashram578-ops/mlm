// The same as on the real server, in a temporary PostgreSQL that is deleted at the end: a limited login, every API test, a backup, a restore, and a database that stops.
// Run: npm run test:launch      It never touches the databases of your own PostgreSQL.
// Two parts that need nothing from each other run at the same time, each with its own PostgreSQL. Only one of them: --part=api or --part=backup
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';

const PART = process.argv.find(a => a.startsWith('--part='))?.slice(7), args = process.argv.slice(2).filter(a => !a.startsWith('--part='));
if (!PART) {
  if (!args.includes('--no-build')) { const b = spawnSync(process.execPath, ['node_modules/next/dist/bin/next', 'build'], { encoding: 'utf8' }); if (b.status) { console.log(b.stdout + b.stderr); process.exit(1); } }
  const codes = await Promise.all(['api', 'backup'].map(p => new Promise(done => { const c = spawn(process.execPath, ['tests/launch.mjs', '--no-build', `--part=${p}`], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', d => { out += d; }); c.once('close', code => { console.log(`--- ${p} ---\n${out}`); done(code ?? 1); }); })));
  process.exit(Math.max(...codes));
}
const BIN = process.env.PG_BIN ?? 'C:/Program Files/PostgreSQL/18/bin', PORT = PART === 'api' ? 5433 : 5434, WEB = PART === 'api' ? 3200 : 3210, home = mkdtempSync(join(tmpdir(), 'almighty-launch-')), data = join(home, 'data'), secret = () => randomBytes(24).toString('hex'), T0 = Date.now();
const [boss, owner, app] = [secret(), secret(), secret()], at = (user, pw, name) => `postgres://${user}:${pw}@localhost:${PORT}/${name}`;
const say = text => console.log(`ok   ${text}  (${((Date.now() - T0) / 1000).toFixed(0)} s)`), tool = (p, args, o = {}) => spawnSync(join(BIN, p), args, { encoding: 'utf8', stdio: 'ignore', ...o });
// "ignore": otherwise the started database keeps our output open.
const startDb = () => { if (tool('pg_ctl', ['start', '-w', '-D', data, '-l', join(home, 'log'), '-o', `-p ${PORT} -c listen_addresses=localhost -c fsync=off`]).status) throw Error('PostgreSQL did not start: ' + readFileSync(join(home, 'log'), 'utf8')); }, stopDb = () => tool('pg_ctl', ['stop', '-w', '-m', 'fast', '-D', data]);
const run = async (url, work) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await work(async (sql, v) => (await c.query(sql, v)).rows); } finally { await c.end(); } };
const node = (args, env, stdio = 'pipe') => spawnSync(process.execPath, args, { encoding: 'utf8', stdio, timeout: 300_000, maxBuffer: 1e9, env: { ...process.env, ...env } });
const fine = r => { assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; }, bad = (r, text) => { assert.notEqual(r.status, 0); assert.match(r.stdout + r.stderr, text); };
/** One fingerprint for each table, from every value in it. */
const picture = q => q(`select table_name n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`).then(async t => { const p = {}; for (const { n } of t) p[n] = Object.values((await q(`select count(*)::int c, md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) h from "${n}" t`))[0]).join(' '); return p; });

let server, code = 1;
try {
  writeFileSync(join(home, 'pw'), boss); if (tool('initdb', ['-D', data, '-U', 'postgres', '-A', 'scram-sha-256', `--pwfile=${join(home, 'pw')}`, '-E', 'UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8']).status) throw Error('initdb failed');
  startDb();
  await run(at('postgres', boss, 'postgres'), async q => { await q(`create role almighty_owner login password '${owner}'`); await q(`create role almighty_site login password '${app}'`); for (const d of ['almighty', 'almighty_test', 'almighty_copy']) await q(`create database ${d} owner almighty_owner`); });
  say('a new PostgreSQL with two logins');

  if (PART === 'api') {
  // The real setup, and once more: the second time there is nothing to do.
  const live = { OWNER_DATABASE_URL: at('almighty_owner', owner, 'almighty'), DATABASE_URL: at('almighty_site', app, 'almighty') };
  assert.match(fine(node(['db/live.ts'], live)), /all tables/); assert.match(fine(node(['db/live.ts'], live)), /up to date/);
  bad(node(['db/live.ts'], { ...live, DATABASE_URL: live.OWNER_DATABASE_URL }), /its own login/);
  const change = 'db/changes/9999-only-a-test.sql';
  try {
    writeFileSync(change, 'BEGIN;\nCREATE TABLE only_a_test (id int);\nSELECT 1 / 0;\nCOMMIT;\n'); bad(node(['db/live.ts'], live), /Nothing was changed: division by zero/);
    await run(live.OWNER_DATABASE_URL, async q => assert.equal((await q(`select to_regclass('only_a_test') t`))[0].t, null));
    writeFileSync(change, 'CREATE TABLE only_a_test (id int);\n'); assert.match(fine(node(['db/live.ts'], live)), /9999-only-a-test/); assert.match(fine(node(['db/live.ts'], live)), /up to date/);
    await run(live.DATABASE_URL, q => q('insert into only_a_test values (1)'));
  } finally { rmSync(change, { force: true }); }
  say('live setup: the first time, again, a wrong change (nothing saved) and a good change');

  const refused = ['ALTER TABLE ledger_entries DISABLE TRIGGER ALL', 'TRUNCATE incomes', 'DROP TABLE payouts', 'CREATE TABLE x (id int)', 'DELETE FROM audit_log', 'UPDATE ledger_entries SET amount_paise = 1', 'DELETE FROM ledger_journals', `SET session_replication_role = replica`, 'DROP FUNCTION forbid_change CASCADE', 'CREATE ROLE x', `COPY members TO PROGRAM 'x'`, `SELECT pg_read_file('postgresql.conf')`, 'DROP TRIGGER audit_log_fixed ON audit_log'];
  await run(live.DATABASE_URL, async q => { for (const sql of refused) await assert.rejects(q(sql), e => /permission denied|must be owner/.test(e.message), sql); });
  say(`the login of the website cannot do ${refused.length} dangerous things`);

  const rules = node(['db/tests/rules.mjs'], { TEST_DATABASE_URL: at('almighty_owner', owner, 'almighty_test') }); if (process.env.TEST_REPORT) writeFileSync(`${process.env.TEST_REPORT}-database.txt`, rules.stdout);
  say(`database rules: ${fine(rules).trim().split('\n').at(-1)}`);
  }

  // Every API test, with the website on the limited login. The backup part needs only some of them, to have data and photos.
  const files = join(home, 'files'), dataKey = randomBytes(32).toString('hex'), site = at('almighty_site', app, 'almighty_test'), list0 = PART === 'api' ? [] : [1, 2, 3, 4, 5, 6].map(i => `tests/part${i}.test.ts`);
  const tests = node(['tests/run.mjs', ...args, ...list0], { TEST_PORT: String(WEB), TEST_DATABASE_URL: at('almighty_owner', owner, 'almighty_test'), SITE_DATABASE_URL: site, TEST_FILES_DIR: files, TEST_DATA_KEY: dataKey });
  if (process.env.TEST_REPORT) writeFileSync(`${process.env.TEST_REPORT}-${PART}.txt`, tests.stdout);      // the name and time of every test
  console.log(tests.stdout.split('\n').filter(l => /^(✖|ℹ (tests|pass|fail))/.test(l)).join('\n')); if (tests.status) { console.log((tests.stdout + tests.stderr).slice(-6000)); throw Error('API tests failed'); }
  say(PART === 'api' ? 'every API test with the limited login' : 'data for the backup');

  if (PART === 'backup') {
  // Backup and restore, with everything that the tests made.
  const env = { DATABASE_URL: site, FILES_DIR: files, BACKUP_DIR: join(home, 'backup'), BACKUP_KEY: randomBytes(32).toString('hex'), DATA_KEY: dataKey, PG_BIN: BIN }, list = () => readdirSync(join(env.BACKUP_DIR, 'database')).sort();
  bad(node(['scripts/backup.ts'], { ...env, BACKUP_KEY: 'short' }), /BACKUP_KEY is missing/); bad(node(['scripts/backup.ts'], { ...env, PG_BIN: home }), /could not start/); assert.deepEqual(existsSync(join(env.BACKUP_DIR, 'database')) ? list() : [], []);   // no half file
  await run(at('almighty_owner', owner, 'almighty_test'), q => q(`update company_settings set updated_at = now() - interval '30 hours' where key = 'backup'`));
  // The made-up members have no really locked PAN. The newest one gets it, because the restore proves with it that the key is right.
  process.env.DATA_KEY = dataKey; const { encrypt } = await import('../src/server/secret.ts');
  await run(at('almighty_owner', owner, 'almighty_test'), q => q(`update members set pan_encrypted = $1, pan_last4 = '234F' where id = (select max(id) from members)`, [encrypt('ABCPE1234F')]));
  // Some tests write a file only in the database. The first backup must notice it. Then the files are made, and all is well.
  const lost = node(['scripts/backup.ts'], env); bad(lost, /WARNING: \d+ files are in the database but not in/); assert.match(lost.stdout, /The backup is ready/);
  await run(site, async q => { assert.ok((await q(`select (value->>'missing')::int n from company_settings where key = 'backup'`))[0].n > 0); for (const f of await q('select storage_key k, not is_private o from files')) for (const k of f.o ? [f.k, `${f.k}-small`] : [f.k]) if (!existsSync(join(files, k))) { mkdirSync(dirname(join(files, k)), { recursive: true }); writeFileSync(join(files, k), k); } });
  for (const f of list()) rmSync(join(env.BACKUP_DIR, 'database', f));
  console.log(fine(node(['scripts/backup.ts'], env)).trim().replace(/^/gm, '     '));
  const file = join(env.BACKUP_DIR, 'database', list()[0]); assert.equal(readFileSync(file).includes('CREATE TABLE'), false);
  // Old copies: day 13 stays, day 20 goes, the first one of an old month stays, more than a year goes.
  const ago = d => `almighty-${new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10)}T01-00-00.dump.locked`, month = d => { const x = new Date(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() - d); return `almighty-${x.toISOString().slice(0, 10)}T01-00-00.dump.locked`; }, middle = month(3).replace('-01T', '-15T');
  for (const f of [ago(13), middle, month(3), month(20)]) writeFileSync(join(env.BACKUP_DIR, 'database', f), 'x');
  assert.match(fine(node(['scripts/backup.ts'], env)), /Photos and papers: 0 new[^]*Deleted 2 old/); const kept = list(); assert.ok(kept.includes(ago(13)) && kept.includes(month(3)) && !kept.includes(middle) && !kept.includes(month(20))); assert.ok(kept.includes(file.split(/[\\/]/).at(-1)));
  say('backup: locked, checked, photos copied once, old ones deleted');

  const back = { ...env, RESTORE_DATABASE_URL: at('almighty_owner', owner, 'almighty_copy'), RESTORE_FILES_DIR: join(home, 'files-copy'), DATABASE_URL: at('almighty_site', app, 'almighty_copy') };
  const broken = join(env.BACKUP_DIR, 'database', 'broken.locked'), bytes = readFileSync(file); bytes[bytes.length >> 1] ^= 1; writeFileSync(broken, bytes);
  bad(node(['scripts/restore.ts', broken], back), /damaged/); bad(node(['scripts/restore.ts', file], { ...back, BACKUP_KEY: '0'.repeat(64) }), /not the key/); bad(node(['scripts/restore.ts', file], { ...back, RESTORE_DATABASE_URL: at('almighty_owner', owner, 'almighty_test') }), /not empty/); bad(node(['scripts/restore.ts', file], { ...back, DATABASE_URL: at('nobody', app, 'almighty_copy') }), /login nobody of the website is not on this server/);
  const before = await run(at('almighty_owner', owner, 'almighty_test'), picture);
  console.log(fine(node(['scripts/restore.ts', file], back)).trim().replace(/^/gm, '     '));
  const after = await run(back.RESTORE_DATABASE_URL, picture); delete before.company_settings; delete after.company_settings;      // only the note about the backup itself is different
  assert.deepEqual(after, before); assert.equal(Object.keys(after).length, 70);
  const all = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => [join(f.parentPath, f.name).slice(dir.length), readFileSync(join(f.parentPath, f.name)).toString('base64')]).sort((a, b) => a[0] < b[0] ? -1 : 1), copy = all(back.RESTORE_FILES_DIR);
  const known = new Set(await run(back.RESTORE_DATABASE_URL, async q => (await q('select storage_key k from files')).map(x => x.k))); assert.ok(copy.length > 5); assert.deepEqual(copy, all(files).filter(([n]) => known.has(n.slice(1).replaceAll('\\', '/').replace(/-small$/, ''))));
  say('restore: every value in every table and every photo is the same; a damaged file, a wrong key and a full database are refused');

  // The website on the restored copy. Then the database stops and comes back.
  const API = `http://localhost:${WEB + 5}`, next = 'node_modules/next/dist/bin/next'; server = spawn(process.execPath, [next, 'start', '-p', String(WEB + 5)], { env: { ...process.env, ...back, FILES_DIR: back.RESTORE_FILES_DIR, NODE_ENV: 'production' }, stdio: 'ignore' });
  const health = async () => { try { return (await fetch(`${API}/api/health`)).status; } catch { return 0; } }, until = async (status, name) => { const a = Date.now(); while (await health() !== status) { if (Date.now() - a > 40_000) throw Error(`${name}: health is ${await health()}`); await wait(300); } return ((Date.now() - a) / 1000).toFixed(1); };
  await until(200, 'copy'); const photo = await run(back.RESTORE_DATABASE_URL, q => q(`select id from files where not is_private order by id limit 1`)); assert.equal((await fetch(`${API}/api/files/${photo[0].id}`)).status, 200); assert.equal((await fetch(`${API}/api/store/products`)).status, 200);
  say('the website works on the restored copy');
  stopDb(); const down = await until(503, 'database down'); assert.equal((await fetch(`${API}/api/store/products?search=x`)).status, 500); startDb(); const up = await until(200, 'database back'); assert.equal((await fetch(`${API}/api/store/products?search=x`)).status, 200);
  say(`the database stopped: health said it after ${down} s, and the website worked again by itself ${up} s after the database came back`);
  }
  code = 0;
} catch (e) { console.error('FAILED', e); }
finally {
  if (server) { server.kill(); await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r)); }
  stopDb(); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });                       // only the temporary folder made above
}
process.exit(code);
