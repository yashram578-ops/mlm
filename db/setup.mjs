// Creates the local databases for development. Run: node db/setup.mjs
// Asks once for the PostgreSQL "postgres" password. It is not shown and not saved.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), envFile = join(here, '..', '.env');
const PSQL = process.env.PSQL ?? 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
const APP = 'almighty_app', DEV = 'almighty_dev', TEST = 'almighty_test';

function askHidden(text) {
  return new Promise(done => {
    if (!process.stdin.isTTY) { console.log('Please run this in a terminal window.'); process.exit(1); }
    process.stdout.write(text);
    let v = '';
    process.stdin.setRawMode(true).setEncoding('utf8').resume();
    process.stdin.on('data', function read(chunk) {
      for (const ch of chunk) {
        if (ch === '\u0003') { console.log('\nStopped.'); process.exit(1); }
        if (ch === '\r' || ch === '\n') {
          process.stdin.off('data', read); process.stdin.setRawMode(false).pause();
          console.log(); return done(v);
        }
        if (ch === '\b' || ch === '\u007f') { if (v) { v = v.slice(0, -1); process.stdout.write('\b \b'); } }
        else { v += ch; process.stdout.write('*'); }
      }
    });
  });
}
// The SQL goes through standard input, so no password appears in a command line.
function sql(user, password, database, input) {
  const r = spawnSync(PSQL, ['-X', '-q', '-A', '-t', '-w', '-v', 'ON_ERROR_STOP=1', '-h', 'localhost', '-U', user, '-d', database, '-f', '-'],
    { input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: password, PGCLIENTENCODING: 'UTF8', PGCONNECT_TIMEOUT: '10' } });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(r.stderr.trim());
  return r.stdout.trim();
}

console.log('\nAlmighty database setup\n');
let admin;
for (let left = 3; ; left--) {
  admin = process.env.PGPASSWORD ?? await askHidden('Type your PostgreSQL password and press Enter: ');
  try { sql('postgres', admin, 'postgres', 'select 1'); break; }
  catch (e) {
    if (!/password authentication failed|no password supplied/.test(e.message)) { console.log('Could not connect:', e.message); process.exit(1); }
    if (left === 1 || process.env.PGPASSWORD) { console.log('The password is still wrong. Run the setup again when you have it.'); process.exit(1); }
    console.log('That password is not correct. Try again.');
  }
}
const pg = (database, q) => sql('postgres', admin, database, q);
try {
  // The website uses its own limited login, never the postgres one.
  const saved = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  const appPw = saved.match(/^DATABASE_URL=postgres:\/\/almighty_app:([0-9a-f]+)@/m)?.[1] ?? randomBytes(24).toString('hex');
  const verb = pg('postgres', `select 1 from pg_roles where rolname = '${APP}'`) ? 'ALTER' : 'CREATE';
  pg('postgres', `${verb} ROLE ${APP} LOGIN PASSWORD '${appPw}'`);
  for (const d of [DEV, TEST]) {
    if (!pg('postgres', `select 1 from pg_database where datname = '${d}'`)) pg('postgres', `CREATE DATABASE ${d} OWNER ${APP}`);
    else pg('postgres', `ALTER DATABASE ${d} OWNER TO ${APP}`);
  }
  if (!/^DATABASE_URL=/m.test(saved)) writeFileSync(envFile, saved +
    `# Local development only. Never share or upload this file.\nDATABASE_URL=postgres://${APP}:${appPw}@localhost:5432/${DEV}\nTEST_DATABASE_URL=postgres://${APP}:${appPw}@localhost:5432/${TEST}\n`);

  if (!/^DATA_KEY=/m.test(readFileSync(envFile, 'utf8'))) writeFileSync(envFile, `DATA_KEY=${randomBytes(32).toString('hex')}\n`, { flag: 'a' });  // locks PAN and bank details

  const count = () => Number(sql(APP, appPw, DEV, `select count(*) from information_schema.tables where table_schema = 'public'`));
  if (count()) console.log(`${DEV} already has ${count()} tables, so nothing in it was changed.`);
  else for (const f of ['schema.sql', 'seed.sql']) sql(APP, appPw, DEV, readFileSync(join(here, f), 'utf8'));
  console.log(`\nDone. ${DEV} has ${count()} tables. You can go back to the chat.\n`);
} catch (e) { console.log('\nSetup stopped:', e.message); process.exit(1); }
