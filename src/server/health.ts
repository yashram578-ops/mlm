import { statfs } from 'node:fs/promises';
import { remember } from './cache.ts';
import { one, pool, type Db } from './db.ts';

// Only short names are given out. The reasons stay in the server's own log.
export type Problem = 'worker_stopped' | 'worker_job_failing' | 'work_waiting' | 'backup_old' | 'files_missing' | 'disk_almost_full';
const LEAST_FREE = 0.1;                             // of the disk with the photos

const save = (db: Db, key: string, value: object) =>
  db.query('INSERT INTO company_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()', [key, JSON.stringify(value)]);
/** The worker says "I am alive", with the jobs that failed several times one after another. */
export const saveHeartbeat = (failing: string[]) => save(pool, 'worker', { failing });
export const saveBackupDone = (db: Db, b: { name: string; bytes: number; missing: number }) => save(db, 'backup', b);

/** Never waits long: a monitoring service asks every minute, and it must also get an answer when the database is down. */
export const findProblems = () => remember('health', 1, async (): Promise<Problem[]> => {
  const [r, disk] = await Promise.all([one<{ alive: boolean; failing: boolean; waiting: boolean; backup: boolean; missing: boolean }>(pool, `SELECT
      EXISTS (SELECT 1 FROM company_settings WHERE key = 'worker' AND updated_at > now() - interval '3 minutes') AS alive,
      EXISTS (SELECT 1 FROM company_settings WHERE key = 'worker' AND jsonb_array_length(value->'failing') > 0) AS failing,
      EXISTS (SELECT 1 FROM jobs WHERE done_at IS NULL AND created_at < now() - interval '1 hour' AND run_after < now() + interval '1 hour') AS waiting,
      EXISTS (SELECT 1 FROM company_settings WHERE key = 'backup' AND updated_at > now() - interval '26 hours') AS backup,
      EXISTS (SELECT 1 FROM company_settings WHERE key = 'backup' AND (value->>'missing')::int > 0) AS missing`),
    statfs(process.env.FILES_DIR ?? '.').catch(() => undefined)]);
  return [...(r!.alive ? [] : ['worker_stopped' as const]), ...(r!.alive && r!.failing ? ['worker_job_failing' as const] : []), ...(r!.waiting ? ['work_waiting' as const] : []),
    ...(r!.backup ? [] : ['backup_old' as const]), ...(r!.missing ? ['files_missing' as const] : []), ...(disk && disk.bavail / disk.blocks < LEAST_FREE ? ['disk_almost_full' as const] : [])];
});
