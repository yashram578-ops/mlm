// Puts a backup into an EMPTY database and an empty folder, and checks it. It never overwrites anything.
// Run: npm run restore -- path/to/almighty-….dump.locked      Needs RESTORE_DATABASE_URL (a login that owns the empty database) and RESTORE_FILES_DIR.
import { createWriteStream } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { decrypt } from '../src/server/secret.ts';
import { limitedAccess } from '../db/live.ts';
import { checkLocked, postgres, unlockInto } from './locked-file.ts';

const [file] = process.argv.slice(2), url = process.env.RESTORE_DATABASE_URL, to = process.env.RESTORE_FILES_DIR;
if (!file || !url || !to) { console.error('Use: npm run restore -- BACKUP-FILE   with RESTORE_DATABASE_URL and RESTORE_FILES_DIR in the settings.'); process.exit(1); }
const db = new pg.Client({ connectionString: url }); let r: ReturnType<typeof postgres> | undefined;
try {
  await db.connect(); const q = async (sql: string) => (await db.query(sql)).rows;
  if ((await q(`SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace LIMIT 1`)).length) throw new Error('This database is not empty. Make a new empty one. Nothing was changed.');
  const site = process.env.DATABASE_URL && decodeURIComponent(new URL(process.env.DATABASE_URL).username), app = site !== decodeURIComponent(new URL(url).username) && site;
  if (app && !(await db.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [app])).rowCount) throw new Error(`The login ${app} of the website is not on this server. Make it first (launch guide, part 3). Nothing was changed.`);
  await mkdir(to, { recursive: true }); if ((await readdir(to)).length) throw new Error(`${to} is not empty. Choose a new folder. Nothing was changed.`);
  await checkLocked(file); console.log('The backup file is complete.');

  r = postgres('pg_restore', url, ['--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', `--dbname=${new URL(url).pathname.slice(1)}`]);
  r.p.stdout.resume(); await unlockInto(file, r.p.stdin).catch(async e => { await r!.done; throw e; }); await r.done;
  if (app) await db.query(limitedAccess(app));
  await db.query('VACUUM ANALYZE'); console.log('The database is back.');

  const from = join(dirname(dirname(file)), 'files'); let files = 0;
  for (let after = 0; ;) {
    const list = (await db.query('SELECT id::int, storage_key AS key, NOT is_private AS open FROM files WHERE id > $1 ORDER BY id LIMIT 1000', [after])).rows as { id: number; key: string; open: boolean }[];
    if (!list.length) break;
    for (const f of list) for (const key of f.open ? [f.key, `${f.key}-small`] : [f.key]) { await mkdir(dirname(join(to, key)), { recursive: true }); await unlockInto(join(from, `${key}.locked`), createWriteStream(join(to, key), { flags: 'wx' })); files++; }
    after = list.at(-1)!.id;
  }
  console.log(`${files} photos and papers are back.`);

  const [c] = await q(`SELECT (SELECT count(*) FROM members) members, (SELECT count(*) FROM orders) orders, (SELECT count(*) FROM payouts) payouts, (SELECT coalesce(sum(amount_paise), 0) FROM ledger_entries) book,
    (SELECT count(*) FROM (SELECT 1 FROM ledger_entries GROUP BY journal_id HAVING sum(amount_paise) <> 0) x) wrong`);
  console.log(`${c.members} members, ${c.orders} orders, ${c.payouts} payouts.`);
  if (c.book !== '0' || c.wrong !== '0') throw new Error('THE MONEY BOOK DOES NOT BALANCE. Do not use this copy.');
  console.log('The money book balances.');
  const [m] = await q('SELECT pan_encrypted AS pan, pan_last4 AS last FROM members ORDER BY id DESC LIMIT 1');
  if (m) { let pan = ''; try { pan = decrypt(m.pan); } catch { /* wrong key */ } if (!pan.endsWith(m.last)) throw new Error('DATA_KEY IS NOT THE RIGHT ONE: PAN, Aadhaar and bank details cannot be read.'); console.log('DATA_KEY is right.'); }
  console.log('The restore is complete.');
} catch (e) { console.error('THE RESTORE FAILED:', e instanceof Error ? e.message : e); process.exitCode = 1; r?.p.kill(); }
await db.end().catch(() => {});
