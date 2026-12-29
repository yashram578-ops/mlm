// Makes the tables of the real database the first time, and later only the changes that are new. Run: npm run db:live
// OWNER_DATABASE_URL owns the tables and is used only here. The website uses DATABASE_URL, a login that can do much less.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const here = import.meta.dirname, KEY = 'database_changes';
const changes = () => readdirSync(join(here, 'changes')).filter(f => /^\d{4}-.+\.sql$/.test(f)).sort();
const plain = (file: string) => readFileSync(join(here, file), 'utf8').replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, '');

/** The website reads and saves. It cannot change tables, turn off a rule, empty a table, or touch the money book and the activity log after saving. */
export function limitedAccess(role: string): string {
  const r = pg.escapeIdentifier(role);
  return `GRANT USAGE ON SCHEMA public TO ${r};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r};
    REVOKE UPDATE, DELETE ON audit_log, ledger_journals, ledger_entries FROM ${r};
    GRANT MAINTAIN ON incomes, weekly_results, payouts, ledger_accounts, ledger_journals, ledger_entries TO ${r};`;
}
/** Everything in one step: if one part fails, nothing is changed. */
export async function setUp(db: pg.Client, role: string): Promise<string[]> {
  const done: string[] = [];
  await db.query('BEGIN');
  try {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('database-changes', 0))`);
    const isNew = !(await db.query(`SELECT to_regclass('public.company_settings') AS t`)).rows[0].t, all = changes(); let had: string[] = [];
    if (isNew) { await db.query(plain('schema.sql')); await db.query(plain('seed.sql')); done.push('all tables and starting lists'); had = all; }   // the new tables already hold every change
    else had = (await db.query('SELECT value FROM company_settings WHERE key = $1', [KEY])).rows[0]?.value ?? [];
    for (const f of all.filter(x => !had.includes(x))) { await db.query(plain(join('changes', f))); done.push(f); }
    await db.query('INSERT INTO company_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()', [KEY, JSON.stringify(all)]);
    await db.query(limitedAccess(role));
    await db.query('COMMIT');
    return done;
  } catch (e) { await db.query('ROLLBACK'); throw e; }
}

if (import.meta.main) {
  const owner = process.env.OWNER_DATABASE_URL, site = process.env.DATABASE_URL;
  try {
    if (!owner || !site) throw new Error('OWNER_DATABASE_URL and DATABASE_URL are needed in the settings.');
    const a = new URL(owner), b = new URL(site);
    if (a.username === b.username) throw new Error('The website must have its own login, not the one that owns the tables.');
    if (a.host !== b.host || a.pathname !== b.pathname) throw new Error('Both addresses must be the same database.');
    const db = new pg.Client({ connectionString: owner }); await db.connect();
    try { const done = await setUp(db, decodeURIComponent(b.username)); console.log(done.length ? `Done: ${done.join(', ')}.` : 'Nothing new. The database is up to date.'); } finally { await db.end(); }
  } catch (e) { console.error('Nothing was changed:', e instanceof Error ? e.message : e); process.exitCode = 1; }
}
