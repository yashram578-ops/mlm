// Says what is still missing before the website goes live. It only looks and changes nothing. Run on the real server: npm run launch:check
import { access, constants } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { isAbsolute, relative, resolve } from 'node:path';
import { one, pool, rows } from '../src/server/db.ts';
import { findProblems } from '../src/server/health.ts';
import { paymentMode } from '../src/server/razorpay.ts';
import { decrypt } from '../src/server/secret.ts';
import { shopSettings } from '../src/server/shop-settings.ts';

const e = process.env, count = { ok: 0, must: 0, look: 0 };
const say = (good: boolean, text: string, fix: string, kind: 'must' | 'look' = 'must') => { count[good ? 'ok' : kind]++; console.log(`${good ? 'ok  ' : kind === 'must' ? 'MUST' : 'look'}  ${text}${good ? '' : `: ${fix}`}`); };
const part = (name: string) => console.log(`\n${name}`), yes = async (sql: string) => Boolean((await one<{ y: boolean }>(pool, `SELECT (${sql}) AS y`))?.y);
const away = (path: string) => path.startsWith('..') || isAbsolute(path), outside = (folder?: string) => Boolean(folder && away(relative(resolve('.'), resolve(folder)))), hex = (k?: string) => /^[0-9a-f]{64}$/.test(k ?? '');

try {
  part('Server settings');
  say(hex(e.DATA_KEY), 'Secret key for PAN, Aadhaar and bank', 'make DATA_KEY'); say(hex(e.BACKUP_KEY) && e.BACKUP_KEY !== e.DATA_KEY, 'Secret key for backups', 'make BACKUP_KEY, a different one');
  const site = e.SITE_URL?.replace(/\/+$/, ''); say(/^https:\/\/[^/]+$/.test(site ?? ''), 'Website address', 'SITE_URL must be like https://your-website'); say(!e.INSECURE_COOKIE, 'Logins only over https', 'remove INSECURE_COOKIE, it is only for tests');
  const writable = async (d?: string) => Boolean(d) && access(d!, constants.W_OK).then(() => true, () => false);
  say(outside(e.FILES_DIR) && await writable(e.FILES_DIR), 'Folder for photos', 'FILES_DIR must be outside the website folder, and the website must be able to write there');
  say(outside(e.BACKUP_DIR) && await writable(e.BACKUP_DIR) && resolve(e.BACKUP_DIR!) !== resolve(e.FILES_DIR ?? ''), 'Folder for backups', 'BACKUP_DIR must be another folder, best on another disk');
  say(Number(e.UV_THREADPOOL_SIZE) >= Math.min(4, availableParallelism()), 'Password checks together', `set UV_THREADPOOL_SIZE=${availableParallelism()} in the service file`, 'look');
  say(!e.RAZORPAY_API, 'The real Razorpay is used', 'remove RAZORPAY_API, it is only for tests'); const byBank = await yes(`EXISTS (SELECT 1 FROM company_settings WHERE key = 'shop' AND value->'payment'->>'bankTransfer' = 'true') AND EXISTS (SELECT 1 FROM company_bank_accounts WHERE is_active AND show_to_buyers)`);
  say(paymentMode() === 'live', 'Razorpay', paymentMode() === 'test' ? 'these are test keys, so no real money comes in' : byBank ? 'not connected. Buyers can only pay by bank transfer, and staff confirm every payment' : 'put the keys in the server settings, or turn on bank transfer', paymentMode() === 'off' && byBank ? 'look' : 'must');

  part('Database');
  say(!e.OWNER_DATABASE_URL && !e.RESTORE_DATABASE_URL, 'The owner login of the database is kept away from the website', 'move OWNER_DATABASE_URL and RESTORE_DATABASE_URL from .env to .env.owner');
  say(await yes(`NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolsuper OR rolcreaterole OR rolcreatedb)) AND NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tableowner = current_user)`), 'The website has a limited login', 'use a login that does not own the tables, then run npm run db:live');
  say(await yes(`NOT has_table_privilege('ledger_entries', 'UPDATE') AND NOT has_table_privilege('ledger_entries', 'DELETE') AND NOT has_table_privilege('audit_log', 'DELETE')`), 'The money book and activity log are protected', 'run npm run db:live');
  say(await yes(`has_table_privilege('payouts', 'MAINTAIN')`), 'Large payouts stay fast', 'run npm run db:live');
  say(!await yes(`EXISTS (SELECT 1 FROM logins WHERE login_name LIKE '%example.test')`), 'No test data', 'start with an empty database');
  const pan = await one<{ pan: Buffer; last: string }>(pool, 'SELECT pan_encrypted AS pan, pan_last4 AS last FROM members ORDER BY id DESC LIMIT 1');
  if (pan) { let text = ''; try { text = decrypt(pan.pan); } catch { /* wrong key */ } say(text.endsWith(pan.last), 'The secret key fits the saved details', 'DATA_KEY is not the key that was used. Find the right one before anything else'); }

  part('People');
  say(await yes(`EXISTS (SELECT 1 FROM admins a JOIN logins l ON l.id = a.login_id WHERE a.is_super AND a.is_active AND NOT l.must_change_password)`), 'Super admin with an own password', 'npm run admin:create, then log in once');
  const payers = await one<{ check: number; approve: number; people: number }>(pool, `SELECT count(*) FILTER (WHERE c)::int AS check, count(*) FILTER (WHERE p)::int AS approve, count(*) FILTER (WHERE c OR p)::int AS people FROM (SELECT
    a.is_super OR EXISTS (SELECT 1 FROM admin_permissions x WHERE x.admin_id = a.id AND x.module_code = 'payouts' AND x.action = 'check') AS c, a.is_super OR EXISTS (SELECT 1 FROM admin_permissions x WHERE x.admin_id = a.id AND x.module_code = 'payouts' AND x.action = 'approve') AS p FROM admins a WHERE a.is_active) y`);
  say(payers!.check > 0 && payers!.approve > 0 && payers!.people > 1, 'Two people for payouts', 'one admin checks, a different one approves');
  say(await yes('EXISTS (SELECT 1 FROM members)'), 'The first member', 'npm run member:create-first');

  part('Income settings');
  const plan = await one<{ id: number; active: boolean; missing: string[] }>(pool, `SELECT id, status = 'active' AS active, array_remove(ARRAY[CASE WHEN orange_min_paise IS NULL THEN 'Orange minimum' END, CASE WHEN week_closes_on IS NULL THEN 'weekly closing day' END, CASE WHEN red_valid_days IS NULL THEN 'Red days' END,
    CASE WHEN orange_upgrade_days IS NULL THEN 'Orange days' END, CASE WHEN tds_bp IS NULL THEN 'TDS' END], NULL) AS missing FROM plan_versions WHERE status = 'draft' OR effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY status = 'active' DESC, effective_from DESC LIMIT 1`);
  say(Boolean(plan?.active), 'The settings are active', `fill ${plan?.missing.join(', ') || 'everything'}, then make them active`);
  const empty = plan && await one<{ percent: number; least: number; bonus: number; rating: boolean }>(pool, `SELECT count(*) FILTER (WHERE commission_bp IS NULL)::int AS percent, count(*) FILTER (WHERE monthly_min_paise IS NULL)::int AS least, count(*) FILTER (WHERE level_bonus_paise IS NULL)::int AS bonus,
    (SELECT team_rating_rules IS NOT NULL FROM plan_versions WHERE id = $1) AS rating FROM plan_levels WHERE plan_version_id = $1`, [plan.id]);
  if (empty) { say(!empty.percent, 'Commission of every level', `${empty.percent} level has none`); say(!empty.least, 'Monthly purchase of every level', `${empty.least} levels have none`); say(!empty.bonus, 'Level bonus', `${empty.bonus} levels have none, so nothing is paid`, 'look'); say(empty.rating, 'Team rating', 'the amounts are empty, so it is not shown', 'look'); }

  part('Shop');
  const s = await shopSettings(pool); say(!s.missing.length, 'Seller, delivery and payment', s.missing.join(', ')); say(s.couriers.some(c => c.isActive), 'Courier companies', 'add at least one');
  say(await yes('EXISTS (SELECT 1 FROM products WHERE is_published)'), 'Products on sale', 'add the products'); const pins = (await one<{ n: number }>(pool, 'SELECT count(*)::int AS n FROM pincodes'))!.n; say(pins > 10_000, 'Pincode list of India', `${pins} are loaded`);

  part('Website text and messages');
  const pages = (await rows<{ slug: string }>(pool, 'SELECT slug FROM pages WHERE is_published')).map(p => p.slug); say(pages.length >= 4, 'Pages', `${pages.length} published. Needed: about, terms, privacy, and shipping and returns`);
  const company = await one<{ value: Record<string, unknown> }>(pool, `SELECT value FROM company_settings WHERE key = 'company'`); say(Boolean(company?.value.phone && company.value.email && company.value.address), 'Company phone, email and address', 'fill them in the website content');
  for (const c of ['SMS', 'EMAIL'] as const) say(Boolean(e[`${c}_API`] && e[`${c}_KEY`]), `${c} company`, 'not connected, so only app messages are sent', 'look');

  part('Running now');
  const problems = await findProblems(), words = { worker_stopped: 'the worker is not running', worker_job_failing: 'a job of the worker fails, look in its log', work_waiting: 'messages wait for more than an hour', backup_old: 'no backup in the last 26 hours', files_missing: 'some photos are in the database but not in the folder, look in the log of the backup', disk_almost_full: 'the disk is almost full' };
  for (const [name, text] of Object.entries(words)) say(!problems.includes(name as never), { worker_stopped: 'Worker', worker_job_failing: 'Jobs of the worker', work_waiting: 'Messages', backup_old: 'Backup', files_missing: 'Every photo is there', disk_almost_full: 'Space on the disk' }[name]!, text);
  if (site) {
    const open = (url: string) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(() => undefined), r = await open(`${site}/api/health`), plain = await open(`${site.replace('https:', 'http:')}/api/health`);
    say(r?.status === 200 && Boolean(r.headers.get('strict-transport-security')), 'The website answers over https', 'check nginx and the certificate'); say(plain === undefined || (plain.status >= 301 && plain.status <= 308), 'http goes to https', 'check nginx');
  }
  console.log(`\n${count.ok} are ready. ${count.must} must be done before launch. ${count.look} should be looked at.`); process.exitCode = count.must ? 1 : 0;
} catch (x) { console.error('The check stopped:', x instanceof Error ? x.message : x); process.exitCode = 1; }
await pool.end();
