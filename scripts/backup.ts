// Makes a locked backup of the database and the photos, checks it, and deletes old ones. Run every day: npm run backup
import { createReadStream } from 'node:fs';
import { access, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { one, pool, rows } from '../src/server/db.ts';
import { saveBackupDone } from '../src/server/health.ts';
import { backupKey, checkLocked, lockInto, postgres } from './locked-file.ts';

const DAYS = 14, MONTHS = 12, folder = process.env.BACKUP_DIR, photos = process.env.FILES_DIR ?? 'storage';
if (!folder) { console.error('BACKUP_DIR is missing in the server settings.'); process.exit(1); }
const exists = (path: string) => access(path).then(() => true, () => false);

let dump: ReturnType<typeof postgres> | undefined;
const guard = await pool.connect().catch(e => { console.error('THE BACKUP FAILED: the database does not answer.', e.message); process.exit(1); });
guard.on('error', () => {});
try {
  if (!(await guard.query(`SELECT pg_try_advisory_lock(hashtextextended('backup', 0)) AS mine`)).rows[0].mine) throw new Error('Another backup is still running.');

  // 1. The database. Everything in it is from the same moment, also while people use the website.
  const name = `almighty-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.dump.locked`, file = join(folder, 'database', name);
  backupKey();                                       // a wrong key is found before the work starts
  dump = postgres('pg_dump', process.env.DATABASE_URL!, ['--format=custom', '--no-owner', '--no-privileges']); dump.p.stdin.end();
  const bytes = await lockInto(dump.p.stdout, file, dump.done);
  try { await checkLocked(file); } catch (e) { await rm(file, { force: true }); throw e; }
  console.log(`Database: ${name}, ${(bytes / 1e6).toFixed(1)} MB, checked.`);

  // 2. The photos and papers. They never change, so each one is copied once. "--all-files", or a new folder, looks at all of them again.
  const saved = join(folder, 'files'); await mkdir(saved, { recursive: true });
  const last = process.argv.includes('--all-files') || !(await readdir(saved)).length ? undefined : await one<{ at: Date }>(pool, `SELECT updated_at AS at FROM company_settings WHERE key = 'backup'`), missing: string[] = [];
  let copied = 0;
  for (let after = 0; ;) {
    const list = await rows<{ id: number; key: string; open: boolean }>(pool, `SELECT id, storage_key AS key, NOT is_private AS open FROM files WHERE id > $1 AND ($2::timestamptz IS NULL OR created_at > $2::timestamptz - interval '2 days') ORDER BY id LIMIT 1000`, [after, last?.at ?? null]);
    if (!list.length) break;
    for (const f of list) for (const key of f.open ? [f.key, `${f.key}-small`] : [f.key]) {
      const to = join(saved, `${key}.locked`); if (await exists(to)) continue;
      if (!await exists(join(photos, key))) { missing.push(key); continue; }
      await lockInto(createReadStream(join(photos, key)), to); copied++;
    }
    after = list.at(-1)!.id;
  }
  console.log(`Photos and papers: ${copied} new.`);
  // The backup is still good, but somebody must hear about it: the health API says it too.
  if (missing.length) { console.error(`WARNING: ${missing.length} files are in the database but not in ${photos}, for example ${missing[0]}`); process.exitCode = 1; }

  // 3. Old ones: the last 14 days stay, and the first one of each month for a year. Only after a new good one.
  const all = (await readdir(join(folder, 'database'))).filter(f => /^almighty-\d{4}-\d\d-\d\dT[\d-]+\.dump\.locked$/.test(f)).sort(), months = new Set<string>(), old: string[] = [];
  for (const f of all) {
    const day = f.slice(9, 19), age = (Date.now() - Date.parse(day)) / 86_400_000, first = !months.has(day.slice(0, 7)); months.add(day.slice(0, 7));
    if (age > DAYS && !(first && age < MONTHS * 31)) old.push(f);
  }
  for (const f of old) await rm(join(folder, 'database', f));
  if (old.length) console.log(`Deleted ${old.length} old backups.`);
  await saveBackupDone(pool, { name, bytes: (await stat(file)).size, missing: missing.length });
  console.log('The backup is ready.');
} catch (e) { console.error('THE BACKUP FAILED:', e instanceof Error ? e.message : e); process.exitCode = 1; dump?.p.kill(); }
guard.release(); await pool.end();
