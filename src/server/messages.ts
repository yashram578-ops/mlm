import { forget, remember } from './cache.ts';
import type { Words } from './catalogue.ts';
import { one, pool, rows, transaction, type Db } from './db.ts';
import { ApiError } from './errors.ts';
import { dayWords, monthWords, rupeeWords } from './income-words.ts';
import { addDays } from './periods.ts';
import { getPlan, planOn } from './plans.ts';
import { ready, send, type Channel } from './senders.ts';
import type { Actor } from './session.ts';
import { PAGE } from './team.ts';

/**
 * Messages to members and customers. A change saves a small job in the same step, so no message is lost. The worker
 * makes an app message from it, and an SMS or email when staff have turned that one on.
 */
type Data = Partial<{ order: string; orderId: number; courier: string; tracking: string; date: string; month: string; amount: number; reason: string; ticket: string; ticketId: number; title: string; text: string; link: string; leave: string }>;
/** Every message, and the words in {brackets} that it may use. {name} is possible everywhere. */
const MESSAGES: Record<string, (keyof Data)[]> = {
  order_confirmed: ['order'], order_processing: ['order'], order_shipped: ['order', 'courier', 'tracking'], order_out_for_delivery: ['order'], order_delivered: ['order'], order_cancelled: ['order'], return_approved: ['order', 'amount'], return_rejected: ['order', 'reason'],
  became_orange: ['order', 'date'], became_green: ['order'], kyc_approved: [], kyc_rejected: ['reason'], payout_approved: ['amount'], payout_held: ['amount'], payout_paid: ['amount'], payout_failed: ['amount', 'reason'],
  red_reminder: ['date'], orange_reminder: ['date'], purchase_reminder: ['amount', 'date'], purchase_missed: ['amount', 'month'], ticket_answered: ['ticket'], newsletter: ['title', 'text', 'link', 'leave'],
};
type Template = { code: string; channel: 'app' | Channel; subject: Words; body: Words; approvalId: string | null; isActive: boolean };
const templates = () => remember('messages', 60, async () => new Map((await rows<Template>(pool, 'SELECT code, channel, subject, body, sms_approval_id AS "approvalId", is_active AS "isActive" FROM message_templates')).map(t => [`${t.code}:${t.channel}`, t])));
export const forgetWords = () => forget('messages');

/** A wrong word in {brackets} would be shown to lakhs of people, so it is refused. */
export function checkWords(code: string, c: { subject?: Words; body?: Words }): void {
  const allowed = ['name', ...MESSAGES[code] ?? []];
  for (const [field, w] of Object.entries(c)) if (field === 'subject' || field === 'body') for (const [l, text] of Object.entries(w as Words))
    for (const m of text.matchAll(/\{([^{}]*)\}/g)) if (!allowed.includes(m[1]!)) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: `${field}.${l}`, message: `${m[0]} is not possible here. Possible: ${allowed.map(a => `{${a}}`).join(', ')}` }] });
}
/** Puts the values in, and writes amounts and dates as people read them. */
function fill(w: Words, d: Data & { name: string }, language: string): string {
  const text = w[language as keyof Words] ?? w.en, l = w[language as keyof Words] ? language : 'en';
  return text.replace(/\{(\w+)\}/g, (all, k: keyof typeof d) => { const v = d[k]; return v === undefined || v === null ? all : k === 'amount' ? rupeeWords(v as number) : k === 'date' ? dayWords(l, v as string) : k === 'month' ? monthWords(l, v as string) : String(v); });
}

// ----- For the app -----

type Reader = Pick<Actor, 'loginId' | 'name' | 'kind' | 'memberType'>;
type Announcement = { id: number; title: Words; body: Words; audience: string; at: Date };
/** Messages to all members of the last 6 months. They are few, so every web server keeps them in memory. */
const announcements = () => remember('announcements', 30, () => rows<Announcement>(pool, `SELECT id, title, body, audience, created_at AS at FROM announcements WHERE created_at > now() - interval '6 months' ORDER BY id DESC LIMIT 500`));
/** What this person has not read yet, and the messages to all members since they joined. */
async function newFor(r: Reader) {
  const [me, all] = await Promise.all([one<{ seen: number; since: Date; n: number }>(pool, `SELECT announcements_seen AS seen, created_at AS since, (SELECT count(*)::int FROM (SELECT 1 FROM notifications WHERE login_id = l.id AND read_at IS NULL LIMIT 100) x) AS n FROM logins l WHERE id = $1`, [r.loginId]), r.kind === 'member' ? announcements() : []]);
  const mine = all.filter(a => (a.audience === 'all' || a.audience === r.memberType) && a.at >= me!.since);
  return { seen: me!.seen, mine, count: me!.n + mine.filter(a => a.id > me!.seen).length };
}
export const unread = async (r: Reader) => (await newFor(r)).count;
export async function myMessages(r: Reader, language: string, before?: number) {
  const [list, words, { seen, mine, count }, start] = await Promise.all([rows<{ id: number; template: string; data: Data; at: Date; isRead: boolean }>(pool, `SELECT id, template, data, created_at AS at, read_at IS NOT NULL AS "isRead" FROM notifications WHERE login_id = $1 AND ($2::bigint IS NULL OR id < $2) ORDER BY id DESC LIMIT ${PAGE + 1}`, [r.loginId, before ?? null]), templates(), newFor(r),
    before ? one<{ at: Date }>(pool, 'SELECT created_at AS at FROM notifications WHERE id = $1 AND login_id = $2', [before, r.loginId]) : undefined]);
  const shown = list.slice(0, PAGE), more = list.length > PAGE, { name } = r, text = (w: Words, d: Data) => fill(w, { ...d, name }, language);
  const own = shown.flatMap(m => { const t = words.get(`${m.template}:app`); return t ? [{ id: m.id as number | null, announcementId: null as number | null, about: m.template, title: text(t.subject, m.data), text: text(t.body, m.data), orderId: m.data.orderId ?? null, ticketId: m.data.ticketId ?? null, at: m.at, isRead: m.isRead }] : []; });
  // Messages to all members are put between the own ones, by time. Each one is on exactly one page.
  const until = before ? start?.at ?? new Date(0) : undefined, from = more ? shown.at(-1)!.at : new Date(0);
  const all = mine.filter(a => (!until || a.at < until) && a.at >= from).map(a => ({ id: null, announcementId: a.id, about: 'announcement', title: text(a.title, {}), text: text(a.body, {}), orderId: null, ticketId: null, at: a.at, isRead: a.id <= seen }));
  return { messages: [...own, ...all].sort((a, b) => b.at.getTime() - a.at.getTime()), unread: count, next: more ? shown.at(-1)!.id : null };
}
export async function markRead(loginId: number, b: { upTo?: number; announcementUpTo?: number }): Promise<void> {
  if (b.upTo) await pool.query('UPDATE notifications SET read_at = now() WHERE login_id = $1 AND id <= $2 AND read_at IS NULL', [loginId, b.upTo]);
  // Never more than what exists, so a message that comes later is always new.
  if (b.announcementUpTo) await pool.query('UPDATE logins SET announcements_seen = greatest(announcements_seen, least($2, (SELECT coalesce(max(id), 0) FROM announcements))) WHERE id = $1', [loginId, b.announcementUpTo]);
}

// ----- The worker: from a job to messages -----

type To = { loginId: number | null; name: string; language: string; mobile: string; email: string | null; code: string; data: Data };
async function deliver(db: Db, list: To[], isBulk: boolean): Promise<void> {
  if (!list.length) return;
  const words = await templates(), app = list.filter(p => words.get(`${p.code}:app`)?.isActive);
  if (app.length) await db.query(`INSERT INTO notifications (login_id, template, data) SELECT * FROM unnest($1::bigint[], $2::text[], $3::jsonb[])`, [app.map(p => p.loginId), app.map(p => p.code), app.map(p => JSON.stringify(p.data))]);
  for (const channel of ['sms', 'email'] as const) {
    if (!ready(channel)) continue;                                               // the client has not chosen the service yet
    const some = list.filter(p => words.get(`${p.code}:${channel}`)?.isActive && (channel === 'sms' || p.email));
    if (some.length) await db.query(`INSERT INTO sent_messages (login_id, to_email, template_code, channel, subject, body, is_bulk) SELECT a, e, b, $1, c, d, $2 FROM unnest($3::bigint[], $4::text[], $5::text[], $6::text[], $7::text[]) x(a, e, b, c, d)`,
      [channel, isBulk, some.map(p => p.loginId), some.map(p => p.loginId === null ? p.email : null), some.map(p => p.code), ...(['subject', 'body'] as const).map(k => some.map(p => fill(words.get(`${p.code}:${channel}`)![k], { ...p.data, name: p.name }, p.language)))]);
  }
}

const PERSON = `m.login_id AS "loginId", m.full_name AS name, m.language, m.mobile, m.email`, SOME = 5000;
type Part = { list: To[]; last?: number };
type Payload = { message: string; orderId?: number; memberId?: number; data?: Data; runId?: number; articleId?: number; paid?: number[]; failed?: number[]; day?: string; until?: string; after?: number };
const many = async (db: Db, sql: string, values: unknown[]): Promise<Part> => { const list = await rows<To & { key: number }>(db, `${sql} LIMIT ${SOME}`, values); return { list, last: list.length === SOME ? list.at(-1)!.key : undefined }; };

/** For one job: the people and what they are told. Long lists come in parts of 5,000; "after" is where the last part ended. */
const WORK: Record<string, (db: Db, p: Payload) => Promise<Part>> = {
  order_message: async (db, p) => ({ list: await rows<To>(db, `SELECT coalesce(m.login_id, c.login_id) AS "loginId", coalesce(m.full_name, c.full_name) AS name, coalesce(m.language, 'en') AS language, coalesce(m.mobile, c.mobile) AS mobile, coalesce(m.email, c.email) AS email, $2 AS code,
      jsonb_strip_nulls(jsonb_build_object('order', o.order_no, 'orderId', o.id, 'courier', k.name, 'tracking', o.tracking_no, 'date', m.upgrade_deadline)) || $3::jsonb AS data
    FROM orders o LEFT JOIN members m ON m.id = o.member_id LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN couriers k ON k.id = o.courier_id WHERE o.id = $1`, [p.orderId, p.message, JSON.stringify(p.data ?? {})]) }),
  member_message: async (db, p) => ({ list: (await rows<To>(db, `SELECT ${PERSON} FROM members m WHERE m.id = $1`, [p.memberId])).map(m => ({ ...m, code: p.message, data: p.data ?? {} })) }),
  payout_messages: (db, p) => many(db, `SELECT p.id AS key, ${PERSON}, CASE WHEN p.hold_reason = 'kyc' THEN 'payout_held' ELSE 'payout_approved' END AS code, jsonb_build_object('amount', p.net_paise) AS data
    FROM payouts p JOIN members m ON m.id = p.member_id WHERE p.run_id = $1 AND p.id > $2 AND p.hold_reason IS DISTINCT FROM 'blocked' ORDER BY p.id`, [p.runId, p.after ?? 0]),
  payout_results: (db, p) => many(db, `SELECT p.id AS key, ${PERSON}, 'payout_' || p.status AS code, jsonb_strip_nulls(jsonb_build_object('amount', p.net_paise, 'reason', p.fail_reason)) AS data
    FROM payouts p JOIN members m ON m.id = p.member_id WHERE p.id > $1 AND ((p.id = ANY($2) AND p.status = 'paid') OR (p.id = ANY($3) AND p.status = 'failed')) ORDER BY p.id`, [p.after ?? 0, p.paid ?? [], p.failed ?? []]),
  missed_messages: (db, p) => many(db, `SELECT r.member_id AS key, ${PERSON}, 'purchase_missed' AS code, jsonb_build_object('amount', r.missed_paise, 'month', (SELECT d.starts_on FROM payout_runs x JOIN periods d ON d.id = x.period_id WHERE x.id = $1)) AS data
    FROM monthly_results r JOIN members m ON m.id = r.member_id WHERE r.run_id = $1 AND r.member_id > $2 AND r.missed_paise > 0 AND m.status <> 'blocked' ORDER BY r.member_id`, [p.runId, p.after ?? 0]),
  newsletter: (db, p) => many(db, `SELECT s.id AS key, NULL::bigint AS "loginId", '' AS name, s.language, '' AS mobile, s.email, 'newsletter' AS code, jsonb_build_object('title', coalesce(a.title->>s.language, a.title->>'en'),
      'text', coalesce(a.summary->>s.language, a.summary->>'en', ''), 'link', $3 || '/newsletters/' || a.slug, 'leave', $3 || '/newsletters/leave/' || s.token) AS data
    FROM newsletter_subscribers s JOIN articles a ON a.id = $1 AND a.published_at <= now() WHERE s.id > $2 ORDER BY s.id`, [p.articleId, p.after ?? 0, site()]),
  red_reminders: (db, p) => many(db, `SELECT m.id AS key, ${PERSON}, 'red_reminder' AS code, jsonb_build_object('date', m.red_expires_on) AS data FROM members m WHERE m.type = 'red' AND m.status = 'pending' AND m.red_expires_on = $1 AND m.id > $2 ORDER BY m.id`, [p.until, p.after ?? 0]),
  orange_reminders: (db, p) => many(db, `SELECT m.id AS key, ${PERSON}, 'orange_reminder' AS code, jsonb_build_object('date', m.upgrade_deadline) AS data FROM members m WHERE m.type = 'orange' AND m.status = 'active' AND m.upgrade_deadline = $1 AND m.id > $2 ORDER BY m.id`, [p.until, p.after ?? 0]),
  purchase_reminders: async (db, p) => {
    const planId = (await one<{ id: number | null }>(db, `SELECT ${planOn(`date_trunc('month', $1::date)::date`)} AS id`, [p.day]))?.id;
    if (!planId) return { list: [] };
    const plan = await getPlan(db, planId);
    const some = await rows<To & { key: number; type: string; pairs: number; bought: number }>(db, `SELECT m.id AS key, ${PERSON}, m.type, m.total_pairs AS pairs, b.paise AS bought FROM (SELECT * FROM members WHERE id > $2 AND type <> 'red' AND status = 'active' ORDER BY id LIMIT ${SOME}) m
      CROSS JOIN LATERAL (SELECT coalesce(sum(items_paise), 0)::bigint AS paise FROM orders o WHERE o.member_id = m.id AND o.paid_at >= date_trunc('month', $1::date::timestamp) AT TIME ZONE 'Asia/Kolkata') b ORDER BY m.id`, [p.day, p.after ?? 0]);
    const list = some.flatMap(m => { const needed = m.type === 'orange' ? plan.orangeMonthlyMinPaise : plan.levels.findLast(l => l.minPairs <= m.pairs)?.monthlyMinPaise, left = (needed ?? 0) - m.bought; return left > 0 ? [{ ...m, code: 'purchase_reminder', data: { amount: left, date: p.until! } }] : []; });
    return { list, last: some.length === SOME ? some.at(-1)!.key : undefined };
  },
};

/** Does the waiting jobs, the oldest first. One job, or one part of it, is one step: if it stops, nothing is sent twice. */
export async function makeMessages(seconds = 20): Promise<number> {
  const end = Date.now() + seconds * 1000, kinds = Object.keys(WORK); let done = 0;
  while (Date.now() < end) {
    let id = 0;
    try {
      const more = await transaction(async db => {
        await db.query('SET LOCAL statement_timeout = 60000');
        const job = await one<{ id: number; kind: string; payload: Payload }>(db, `SELECT id, kind, payload FROM jobs WHERE done_at IS NULL AND run_after <= now() AND kind = ANY($1) ORDER BY run_after, id LIMIT 1 FOR UPDATE SKIP LOCKED`, [kinds]);
        if (!job) return false;
        id = job.id;
        const { list, last } = await WORK[job.kind]!(db, job.payload);
        await deliver(db, list, !['order_message', 'member_message'].includes(job.kind));
        if (last === undefined) await db.query('UPDATE jobs SET done_at = now(), last_error = NULL WHERE id = $1', [job.id]);
        // The next part waits behind the newer single messages.
        else await db.query(`UPDATE jobs SET payload = payload || jsonb_build_object('after', $2::bigint), run_after = clock_timestamp() WHERE id = $1`, [job.id, last]);
        return true;
      });
      if (!more) return done;
      done++;
    } catch (e) {
      if (!id) throw e;
      console.error(`message job ${id} failed`, e);                              // tried again later: after 2, 4, 8 minutes, and at most every hour
      await pool.query(`UPDATE jobs SET attempts = attempts + 1, last_error = left($2, 500), run_after = now() + least(60, 2 ^ least(attempts + 1, 6)) * interval '1 minute' WHERE id = $1`, [id, String(e)]);
    }
  }
  return done;
}

// ----- The worker: SMS and email -----

const TRIES = 5;
/** The database is never held while the other company answers. Order messages go before long lists. */
export async function sendWaiting(seconds = 20): Promise<{ sent: number; failed: number }> {
  const end = Date.now() + seconds * 1000, count = { sent: 0, failed: 0 };
  const on = (['sms', 'email'] as const).filter(ready); if (!on.length) return count;
  while (Date.now() < end) {
    // Taken for 5 minutes. If the worker stops now, they are tried again after that.
    const list = await rows<{ id: number; channel: Channel; subject: string | null; body: string; attempts: number; to: string | null; approvalId: string | null }>(pool, `
      WITH mine AS (UPDATE sent_messages SET attempts = attempts + 1, run_after = now() + interval '5 minutes' WHERE id IN (SELECT id FROM sent_messages WHERE status = 'waiting' AND run_after <= now() AND channel = ANY($1) ORDER BY is_bulk, run_after, id LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING *)
      SELECT s.id, s.channel, s.subject, s.body, s.attempts, CASE s.channel WHEN 'sms' THEN coalesce(m.mobile, c.mobile) ELSE coalesce(m.email, c.email, s.to_email) END AS "to", t.sms_approval_id AS "approvalId"
      FROM mine s JOIN message_templates t ON t.code = s.template_code AND t.channel = s.channel LEFT JOIN members m ON m.login_id = s.login_id LEFT JOIN customers c ON c.login_id = s.login_id ORDER BY s.is_bulk, s.id`, [on]);
    if (!list.length) return count;
    await Promise.all(Array.from({ length: 10 }, async () => {
      for (let s = list.shift(); s; s = list.shift()) {
        const r = s.to ? await send(s.channel, { id: s.id, to: s.to, subject: s.subject, text: s.body, approvalId: s.approvalId }) : { ok: false as const, again: false, reason: 'There is no number or email address' };
        const over = !r.ok && (!r.again || s.attempts >= TRIES); if (r.ok) count.sent++; else if (over) count.failed++;
        await pool.query(`UPDATE sent_messages SET status = $2, provider_id = $3, fail_reason = $4, sent_at = CASE WHEN $2 = 'sent' THEN now() END, run_after = now() + $5 * interval '1 minute' WHERE id = $1`, [s.id, r.ok ? 'sent' : over ? 'failed' : 'waiting', r.ok ? r.id : null, r.ok ? null : r.reason.slice(0, 300), 2 ** s.attempts]);
      }
    }));
  }
  return count;
}

// ----- The worker: reminders -----

/** Once a day, from 9 in the morning. Red: 3 days before and on the last day. Orange: 7 days before and on the last day. Purchase: 5 days before the month ends. */
export async function planReminders(now = new Date()): Promise<void> {
  const [day, hour] = [now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), Number(now.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }))];
  if (hour < 9) return;
  const next = new Date(`${day.slice(0, 7)}-01T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1); const monthEnd = addDays(next.toISOString().slice(0, 10), -1);
  const plan: [string, string][] = [['red_reminders', addDays(day, 3)], ['red_reminders', day], ['orange_reminders', addDays(day, 7)], ['orange_reminders', day], ...(addDays(day, 5) === monthEnd ? [['purchase_reminders', monthEnd] as [string, string]] : [])];
  for (const [kind, until] of plan) await pool.query('INSERT INTO jobs (kind, job_key, payload) VALUES ($1, $2, $3) ON CONFLICT (job_key) DO NOTHING', [kind, `${kind}:${day}:${until}`, JSON.stringify({ message: kind, day, until })]);
}
const site = () => process.env.SITE_URL?.replace(/\/+$/, '');
/** A newsletter that is published now goes to its readers once, when staff chose that. */
export async function planNewsletters(): Promise<void> {
  if (!ready('email') || !site()) return;
  await pool.query(`INSERT INTO jobs (kind, job_key, payload) SELECT 'newsletter', 'newsletter:' || id, jsonb_build_object('message', 'newsletter', 'articleId', id) FROM articles
    WHERE send_email AND published_at <= now() AND published_at > now() - interval '7 days' ON CONFLICT (job_key) DO NOTHING`);
}
/** App messages are kept for 6 months, and finished jobs for 3 months. */
export async function forgetOldMessages(): Promise<void> {
  for (const [table, months, also] of [['notifications', 6, 'true'], ['jobs', 3, 'done_at IS NOT NULL']] as const)
    for (let n = 1; n; ) n = (await pool.query(`DELETE FROM ${table} WHERE ${also} AND id <= (SELECT max(id) FROM (SELECT id, created_at FROM ${table} ORDER BY id LIMIT 10000) x WHERE created_at < now() - $1 * interval '1 month')`, [months])).rowCount ?? 0;
}
