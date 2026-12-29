// Empties the TEST database, starts the real server on it, and runs every API test. Run: npm run test:api
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { limitedAccess } from '../db/live.ts';

const url = process.env.TEST_DATABASE_URL, PORT = Number(process.env.TEST_PORT ?? 3100);
if (!url || new URL(url).pathname !== '/almighty_test' || new URL(url).hostname !== 'localhost') throw Error('TEST_DATABASE_URL must be the local almighty_test database');
// With SITE_DATABASE_URL the website uses a limited login, the same as on the real server (tests/launch.mjs).
const site = process.env.SITE_DATABASE_URL ?? url;
const env = { ...process.env, DATABASE_URL: site, OWNER_DATABASE_URL: url, NODE_ENV: 'production', INSECURE_COOKIE: '1', DATA_KEY: process.env.TEST_DATA_KEY ?? randomBytes(32).toString('hex'), UV_THREADPOOL_SIZE: '8', FILES_DIR: process.env.TEST_FILES_DIR ?? mkdtempSync(join(tmpdir(), 'almighty-files-')), API: `http://localhost:${PORT}`,
  // The pretend Razorpay in tests/fake-razorpay.ts. These are not real keys.
  RAZORPAY_API: `http://localhost:${PORT + 1}`, RAZORPAY_KEY_ID: 'rzp_test_pretend', RAZORPAY_KEY_SECRET: 'pretend-secret-key', RAZORPAY_WEBHOOK_SECRET: 'pretend-webhook-key' };
const node = (args, options = {}) => spawnSync(process.execPath, args, { env, encoding: 'utf8', ...options });
const next = 'node_modules/next/dist/bin/next';

async function empty() {
  const db = new pg.Client({ connectionString: url }); await db.connect();
  await db.query('drop schema public cascade; create schema public');
  for (const f of ['schema.sql', 'seed.sql']) await db.query(readFileSync(`db/${f}`, 'utf8'));
  if (site !== url) await db.query(limitedAccess(new URL(site).username));
  await db.end();
  const made = node(['scripts/create-super-admin.ts', 'Test Owner', 'owner@example.test', '9000000001']);
  env.OWNER_PASSWORD = made.stdout.match(/One-time password: (\S+)/)?.[1];
  if (!env.OWNER_PASSWORD) throw Error(made.stdout + made.stderr);
}

const keep = process.argv.includes('--keep');        // --keep uses the data that db/tests/load.mjs made
if (!process.argv.includes('--no-build')) { const b = node([next, 'build'], { stdio: ['ignore', 'pipe', 'inherit'] }); if (b.status) { console.log(b.stdout); process.exit(1); } }
// --web=2 starts several website processes, the same as on the real server. The people of the test are spread over them.
const ports = Array.from({ length: Number(process.argv.find(a => a.startsWith('--web='))?.slice(6) ?? 1) }, (_, i) => PORT + 20 * i); env.API_ALL = ports.map(p => `http://localhost:${p}`).join(',');
const files = process.argv.slice(2).filter(a => !a.startsWith('--')), script = process.argv.includes('--script');
// The last part makes its own weeks, so it starts with an empty database again.
const all = globSync('tests/**/*.test.ts').sort(), last = all.filter(f => f.includes('part9')), rounds = script || files.length ? [files] : [all.filter(f => !last.includes(f)), last];
let code = 0;
for (const round of rounds) {
  if (!keep) await empty();
  const servers = ports.map(p => spawn(process.execPath, [next, 'start', '-p', String(p)], { env, stdio: ['ignore', 'ignore', 'inherit'] }));
  let done = 1;
  try {
    for (const api of env.API_ALL.split(',')) for (let i = 0; ; i++) { try { await fetch(api); break; } catch { if (i > 100) throw Error('the server did not start'); await new Promise(r => setTimeout(r, 200)); } }
    if (script) done = node(round, { stdio: 'inherit' }).status ?? 1;
    else done = node(['--test', '--test-reporter=spec', '--test-concurrency=1', ...round], { stdio: 'inherit' }).status ?? 1;
  } finally { for (const server of servers) { server.kill(); await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r)); } }
  code = Math.max(code, done);
}
if (!process.env.TEST_FILES_DIR) rmSync(env.FILES_DIR, { recursive: true, force: true, maxRetries: 5 });   // only the test photos made above
process.exit(code);
