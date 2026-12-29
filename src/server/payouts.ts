import { z } from 'zod';
import { reason } from './admin-members.ts';
import { ownPassword } from './admins.ts';
import { quoted } from './csv.ts';
import { one, pool, rows, transaction, transactionAgain, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { confirmPassword } from './login.ts';
import { memberId } from './members.ts';
import { book, FINISHED } from './payout-run.ts';
import { receiptNo } from './papers.ts';
import type { Audit } from './route.ts';
import { decrypt } from './secret.ts';
import type { Actor } from './session.ts';
import { asMemberCode, PAGE } from './team.ts';

type Save = (db: Db, e: Audit) => Promise<void>;
type Status = 'preparing' | 'prepared' | 'checked' | 'approved' | 'completed' | 'rejected';
const more = <T extends { id: number }>(list: T[]) => ({ list: list.slice(0, PAGE), next: list.length > PAGE ? list[PAGE - 1]!.id : null });

// ----- For the member -----

export const olderThan = z.object({ before: memberId.optional() });
/** A member sees a payout only after two admins approved it. */
export async function myPayouts(id: number, before?: number) {
  const [list, total] = await Promise.all([rows<{ id: number }>(pool, `SELECT p.id, d.kind, d.starts_on AS "from", d.ends_on AS "to", p.earned_paise AS "earnedPaise", p.held_before_paise AS "heldBeforePaise", p.nano_fee_paise AS "nanoFeePaise", p.tds_paise AS "tdsPaise", p.admin_charge_paise AS "adminChargePaise", p.net_paise AS "netPaise",
      p.status, CASE WHEN p.status = 'held' THEN p.hold_reason END AS "holdReason", p.bank_reference AS "bankReference", p.fail_reason AS "failReason", p.paid_at AS "paidAt", k.bank_name AS "bankName", k.bank_account_last4 AS "bankLast4"
    FROM payouts p JOIN payout_runs r ON r.id = p.run_id AND r.status IN ('approved', 'completed') JOIN periods d ON d.id = r.period_id LEFT JOIN kyc_requests k ON k.id = p.kyc_id AND p.status IN ('sent', 'paid', 'failed')
    WHERE p.member_id = $1 AND ($2::bigint IS NULL OR p.id < $2) ORDER BY p.id DESC LIMIT ${PAGE + 1}`, [id, before ?? null]),
  one(pool, `SELECT coalesce(sum(p.net_paise) FILTER (WHERE p.status = 'held'), 0)::bigint AS "heldPaise", coalesce(sum(p.net_paise) FILTER (WHERE p.status IN ('ready', 'sent', 'failed')), 0)::bigint AS "onTheWayPaise", coalesce(sum(p.net_paise) FILTER (WHERE p.status = 'paid'), 0)::bigint AS "paidPaise",
      coalesce((SELECT status FROM kyc_requests WHERE member_id = $1 AND status <> 'replaced' ORDER BY id DESC LIMIT 1), 'not_sent') AS "kycStatus"
    FROM payouts p JOIN payout_runs r ON r.id = p.run_id AND r.status IN ('approved', 'completed') WHERE p.member_id = $1`, [id])]);
  const { list: payouts, next } = more(list);
  return { ...total, payouts: payouts.map(p => ({ ...p, receiptNo: receiptNo(p.id) })), next };
}

// ----- For staff: the lists -----

const RUN = `r.id, p.kind, p.starts_on AS "from", p.ends_on AS "to", r.status, r.is_empty AS "isEmpty", r.summary, r.created_at AS "preparedAt", r.checked_at AS "checkedAt", c.full_name AS "checkedBy", r.approved_at AS "approvedAt", a.full_name AS "approvedBy",
  r.rejected_at AS "rejectedAt", x.full_name AS "rejectedBy", r.reject_reason AS "rejectReason", r.applied_at IS NOT NULL AS "isSaved"
  FROM payout_runs r JOIN periods p ON p.id = r.period_id LEFT JOIN admins c ON c.id = r.checked_by LEFT JOIN admins a ON a.id = r.approved_by LEFT JOIN admins x ON x.id = r.rejected_by`;
export const runsQuery = z.object({ status: z.enum(['prepared', 'checked', 'approved', 'completed', 'rejected']).optional(), kind: z.enum(['week', 'month']).optional(), before: memberId.optional() });
export async function listRuns(q: z.output<typeof runsQuery>) {
  const { list: runs, next } = more(await rows<{ id: number }>(pool, `SELECT ${RUN} WHERE ($1::text IS NULL OR r.status = $1) AND ($2::text IS NULL OR p.kind = $2) AND ($3::bigint IS NULL OR r.id < $3) ORDER BY r.id DESC LIMIT ${PAGE + 1}`, [q.status ?? null, q.kind ?? null, q.before ?? null]));
  return { runs, next };
}

const SHOW = { all: '', waitForKyc: `AND p.status IN ('held', 'moved') AND p.hold_reason = 'kyc'`, blocked: `AND p.hold_reason = 'blocked'`, overLimit: 'AND p.lost_paise > 0', samePan: 'AND p.same_pan > 1', ready: `AND p.status = 'ready'`, sent: `AND p.status = 'sent'`, paid: `AND p.status = 'paid'`, failed: `AND p.status = 'failed'` };
export const runQuery = z.object({ show: z.enum(Object.keys(SHOW) as [keyof typeof SHOW]).default('all'), search: z.string().trim().regex(/^$|^(alm)?\d{7}$|^\d{10}$/i, 'Type a member ID or a mobile number.').default(''), fileId: memberId.optional(), from: memberId.optional() });
/** The totals come with the first page only. */
export async function openRun(id: number, q: z.output<typeof runQuery>) {
  const run = await one<{ id: number; kind: string; to: string; summary: Record<string, number> | null }>(pool, `SELECT ${RUN} WHERE r.id = $1`, [id]);
  if (!run) throw notFound('This payout list');
  const code = asMemberCode(q.search), values: unknown[] = [id, q.from ?? 0], add = (v: unknown) => `$${values.push(v)}`;
  const search = q.search ? `AND p.member_id = ANY(ARRAY(SELECT id FROM members WHERE ${code ? 'member_code' : 'mobile'} = ${add(code ?? q.search)}))` : '', inFile = q.fileId ? `AND p.bank_file_id = ${add(q.fileId)}` : '';
  const list = rows<{ id: number }>(pool, `SELECT p.id, m.id AS "memberId", m.member_code AS code, m.full_name AS name, 'XXXXXX' || m.pan_last4 AS pan, p.same_pan AS "accountsWithSamePan", p.earned_paise AS "earnedPaise", p.lost_paise AS "lostPaise", p.held_before_paise AS "heldBeforePaise",
      p.nano_fee_paise AS "nanoFeePaise", p.tds_paise AS "tdsPaise", p.admin_charge_paise AS "adminChargePaise", p.net_paise AS "netPaise", p.status, p.hold_reason AS "holdReason", p.bank_file_id AS "fileId", p.bank_reference AS "bankReference", p.fail_reason AS "failReason", p.paid_at AS "paidAt"
    FROM payouts p JOIN members m ON m.id = p.member_id WHERE p.run_id = $1 AND p.id > $2 ${SHOW[q.show]} ${search} ${inFile} ORDER BY p.id LIMIT ${PAGE + 1}`, values);
  if (q.from) { const { list: payouts, next } = more(await list); return { payouts, next }; }
  const [page, last, earlier, files, byStatus] = await Promise.all([list,
    one<{ summary: Record<string, number> }>(pool, `SELECT r.id, p.starts_on AS "from", p.ends_on AS "to", r.summary FROM payout_runs r JOIN periods p ON p.id = r.period_id WHERE p.kind = $1 AND p.ends_on < $2 AND r.status IN ('approved', 'completed') ORDER BY p.ends_on DESC LIMIT 1`, [run.kind, run.to]),
    rows(pool, `SELECT r.id, r.rejected_at AS "rejectedAt", a.full_name AS "rejectedBy", r.reject_reason AS reason, r.summary FROM payout_runs r LEFT JOIN admins a ON a.id = r.rejected_by WHERE r.period_id = (SELECT period_id FROM payout_runs WHERE id = $1) AND r.id <> $1 AND r.status = 'rejected' ORDER BY r.id DESC`, [id]),
    rows(pool, `SELECT f.id, f.file_no AS "fileNo", f.payouts, f.total_paise AS "totalPaise", f.made_at AS "madeAt", a.full_name AS "madeBy", s.sent, s.paid, s.failed FROM bank_files f JOIN admins a ON a.id = f.made_by
      CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE status = 'paid')::int AS paid, count(*) FILTER (WHERE status = 'failed')::int AS failed FROM payouts p WHERE p.bank_file_id = f.id) s WHERE f.run_id = $1 ORDER BY f.file_no DESC`, [id]),
    rows(pool, 'SELECT status, count(*)::int AS count, sum(net_paise)::bigint AS "netPaise" FROM payouts WHERE run_id = $1 GROUP BY status ORDER BY status', [id])]);
  const { list: payouts, next } = more(page);
  return { run: { ...run, last: last ?? null, earlierRejected: earlier, bankFiles: files, byStatus }, payouts, next };
}

// ----- For staff: check, approve -----

const lockRun = async (db: Db, id: number) => {
  const r = await one<{ status: Status; checkedBy: number | null; isSaved: boolean; summary: Record<string, number> }>(db, 'SELECT status, checked_by AS "checkedBy", applied_at IS NOT NULL AS "isSaved", summary FROM payout_runs WHERE id = $1 FOR UPDATE', [id]);
  if (!r) throw notFound('This payout list');
  return r;
};
const already = (status: Status) => new ApiError(409, 'STEP_NOT_POSSIBLE', 'Someone already did this step, or an earlier step is missing. Please open the list again.', { status });
const totals = (s: Record<string, number>) => ({ toPay: s.toPay, toPayPaise: s.toPayPaise, earnedPaise: s.earnedPaise });

export const checkRun = (id: number, adminId: number, audit: Save) => transaction(async db => {
  const r = await lockRun(db, id);
  if (r.status !== 'prepared') throw already(r.status);
  await db.query(`UPDATE payout_runs SET status = 'checked', checked_by = $2, checked_at = now() WHERE id = $1`, [id, adminId]);
  await audit(db, { action: 'payout_checked', entity: 'payout_run', entityId: id, new: totals(r.summary) });
  return { id, status: 'checked' };
});

export const approval = z.discriminatedUnion('decision', [z.strictObject({ decision: z.literal('approve'), password: ownPassword }), z.strictObject({ decision: z.literal('reject'), reason })]);
/** One admin checks, a different admin approves. After a rejection the worker makes the list again. */
export async function decideRun(id: number, b: z.output<typeof approval>, actor: Actor & { adminId: number }, audit: Save) {
  if (b.decision === 'approve') await confirmPassword(actor, b.password);
  return transaction(async db => {
    const r = await lockRun(db, id);
    if (b.decision === 'reject') {
      if (r.status !== 'prepared' && r.status !== 'checked') throw already(r.status);
      await db.query(`UPDATE payout_runs SET status = 'rejected', rejected_by = $2, rejected_at = now(), reject_reason = $3 WHERE id = $1`, [id, actor.adminId, b.reason]);
      await audit(db, { action: 'payout_rejected', entity: 'payout_run', entityId: id, old: { status: r.status }, new: totals(r.summary), reason: b.reason });
      return { id, status: 'rejected' };
    }
    if (r.status !== 'checked') throw already(r.status);
    if (r.checkedBy === actor.adminId) throw new ApiError(409, 'OTHER_ADMIN_NEEDED', 'You checked this list, so a different admin must approve it.');
    await db.query(`UPDATE payout_runs SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1`, [id, actor.adminId]);
    await audit(db, { action: 'payout_approved', entity: 'payout_run', entityId: id, new: totals(r.summary) });
    return { id, status: 'approved' };
  });
}

// ----- For staff: the bank -----

const FILE_ROWS = 10_000;
export const bankFileBody = z.strictObject({ fileId: z.int().positive().optional() });

/**
 * Without a file number: puts the next payouts in a new file and marks them as sent, so they can never be in a second
 * file. With a file number: gives the same file again, without the rows that already have a result.
 */
export async function bankFile(runId: number, fileId: number | undefined, adminId: number, audit: Save) {
  const f = await transactionAgain(async db => {
    await db.query('SET LOCAL statement_timeout = 30000');
    const r = await lockRun(db, runId);
    if (r.status !== 'approved' && r.status !== 'completed') throw new ApiError(409, 'NOT_APPROVED', 'Two admins must approve this list first.');
    if (!r.isSaved) throw new ApiError(409, 'STILL_SAVING', 'The approved amounts are being saved. Please try again in a minute.');
    if (fileId) {
      const old = await one<{ id: number; fileNo: number }>(db, 'SELECT id, file_no AS "fileNo" FROM bank_files WHERE id = $1 AND run_id = $2', [fileId, runId]);
      if (!old) throw notFound('This bank file');
      await audit(db, { action: 'bank_file_downloaded_again', entity: 'payout_run', entityId: runId, new: { fileId, fileNo: old.fileNo } });
      return old;
    }
    // Someone who is blocked now, or whose KYC was rejected after the approval, stays in the list and is not paid yet.
    const next = await rows<{ id: number; kyc: number; paise: number }>(db, `SELECT p.id, k.id AS kyc, p.net_paise AS paise FROM payouts p JOIN members m ON m.id = p.member_id AND m.status <> 'blocked' JOIN kyc_requests k ON k.member_id = m.id AND k.status = 'approved'
      WHERE p.run_id = $1 AND p.status = 'ready' ORDER BY p.id LIMIT ${FILE_ROWS} FOR SHARE OF m, k`, [runId]);
    if (!next.length) throw new ApiError(409, 'NOTHING_TO_SEND', 'There is nothing to send to the bank now.');
    const total = next.reduce((s, p) => s + p.paise, 0);
    const made = (await one<{ id: number; fileNo: number }>(db, `INSERT INTO bank_files (run_id, file_no, payouts, total_paise, made_by) SELECT $1, coalesce(max(file_no), 0) + 1, $2, $3, $4 FROM bank_files WHERE run_id = $1 RETURNING id, file_no AS "fileNo"`, [runId, next.length, total, adminId]))!;
    await db.query(`UPDATE payouts p SET status = 'sent', bank_file_id = $1, kyc_id = x.kyc FROM unnest($2::bigint[], $3::bigint[]) x(id, kyc) WHERE p.id = x.id`, [made.id, next.map(p => p.id), next.map(p => p.kyc)]);
    await audit(db, { action: 'bank_file_made', entity: 'payout_run', entityId: runId, new: { fileId: made.id, fileNo: made.fileNo, payouts: next.length, totalPaise: total } });
    return made;
  });
  const list = await rows<{ id: number; code: string; holder: string; account: Buffer; ifsc: string; paise: number }>(pool, `SELECT p.id, m.member_code AS code, k.bank_holder AS holder, k.bank_account_encrypted AS account, k.ifsc, p.net_paise AS paise
    FROM payouts p JOIN members m ON m.id = p.member_id JOIN kyc_requests k ON k.id = p.kyc_id WHERE p.bank_file_id = $1 AND p.status = 'sent' ORDER BY p.id`, [f.id]);
  const lines = list.map(p => [p.holder, decrypt(p.account), p.ifsc, (p.paise / 100).toFixed(2), `P${p.id}`, p.code].map(v => quoted(String(v))).join(','));
  return { ...f, csv: ['Name,Account number,IFSC,Amount,Reference,Member ID', ...lines].join('\r\n') + '\r\n' };
}

const reference = z.string().trim().min(3, 'Type the bank reference.').max(60), payoutId = z.int().positive();
const paid = { result: z.literal('paid'), reference }, failed = { result: z.literal('failed'), reason: reason.max(200) }, again = { result: z.literal('again') };
/** A whole bank file at once, or up to 500 payouts, each with its own result. */
export const resultsBody = z.union([
  z.strictObject({ fileId: payoutId, ...paid }), z.strictObject({ fileId: payoutId, ...failed }), z.strictObject({ fileId: payoutId, ...again }),
  z.strictObject({ results: z.array(z.discriminatedUnion('result', [z.strictObject({ payoutId, ...paid }), z.strictObject({ payoutId, ...failed }), z.strictObject({ payoutId, ...again })])).min(1).max(500)
    .refine(l => new Set(l.map(r => r.payoutId)).size === l.length, 'The same payout is in the list twice.') }),
]);

/**
 * paid:   the bank paid it. Also corrects a payout that was marked as failed by mistake.
 * failed: the bank could not pay it. Also when the money came back after it was marked as paid.
 * again:  a failed payout goes into the next bank file.
 * The same result twice changes nothing.
 */
export async function saveResults(runId: number, b: z.output<typeof resultsBody>, audit: Save) {
  return transactionAgain(async db => {
    await db.query('SET LOCAL statement_timeout = 30000');
    const r = await lockRun(db, runId);
    if (r.status !== 'approved' && r.status !== 'completed') throw new ApiError(409, 'NOT_APPROVED', 'Two admins must approve this list first.');
    const one_ = 'results' in b ? null : b, all = 'results' in b ? b.results : [];
    if (one_ && !await one(db, 'SELECT 1 FROM bank_files WHERE id = $1 AND run_id = $2', [one_.fileId, runId])) throw notFound('This bank file');
    // The whole file: only the rows that still wait. Single rows keep their own result.
    const list = one_ ? (await rows<{ id: number }>(db, `SELECT id FROM payouts WHERE bank_file_id = $1 AND status = $2 ORDER BY id FOR UPDATE`, [one_.fileId, one_.result === 'again' ? 'failed' : 'sent'])).map(p => ({ ...one_, payoutId: p.id })) : all;
    const ids = list.map(x => x.payoutId);
    const now = new Map(one_ ? [] : (await rows<{ id: number; status: string }>(db, 'SELECT id, status FROM payouts WHERE run_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE', [runId, ids])).map(p => [p.id, p.status]));
    const allowed = { paid: ['sent', 'failed', 'paid'], failed: ['sent', 'paid', 'failed'], again: ['failed', 'ready'] };
    const wrong = one_ ? [] : list.filter(x => !allowed[x.result].includes(now.get(x.payoutId) ?? '')).map(x => ({ payoutId: x.payoutId, status: now.get(x.payoutId) ?? 'not in this list' }));
    if (wrong.length) throw new ApiError(409, 'RESULT_NOT_POSSIBLE', 'Some payouts cannot get this result. Nothing was saved.', { payouts: wrong });

    const TARGET = { paid: 'paid', failed: 'failed', again: 'ready' }, todo = list.filter(x => now.get(x.payoutId) !== TARGET[x.result]), pick = (k: string) => todo.filter(x => x.result === k);
    const good = pick('paid') as { payoutId: number; reference: string }[], bad = pick('failed') as { payoutId: number; reason: string }[], repeat = pick('again').map(x => x.payoutId);
    const back = bad.filter(x => now.get(x.payoutId) === 'paid').map(x => x.payoutId), these = '(SELECT * FROM payouts WHERE id = ANY($1)) p', once = 'pg_current_xact_id()::text';
    // The status decides whether money moves; the rows are locked, so nothing is written twice.
    if (good.length) {
      await db.query(`UPDATE payouts p SET status = 'paid', bank_reference = x.ref, paid_at = now(), fail_reason = NULL FROM unnest($1::bigint[], $2::text[]) x(id, ref) WHERE p.id = x.id`, [good.map(x => x.payoutId), good.map(x => x.reference)]);
      await book(db, { key: `'paid:' || p.id || ':' || ${once}`, text: 'Paid by the bank', from: these, entries: '(x.account, -x.net_paise), (c.bank, x.net_paise)' }, [good.map(x => x.payoutId)]);
    }
    if (bad.length) await db.query(`UPDATE payouts p SET status = 'failed', fail_reason = x.why, paid_at = NULL FROM unnest($1::bigint[], $2::text[]) x(id, why) WHERE p.id = x.id`, [bad.map(x => x.payoutId), bad.map(x => x.reason)]);
    if (back.length) await book(db, { key: `'returned:' || p.id || ':' || ${once}`, text: 'Returned by the bank', from: these, entries: '(x.account, x.net_paise), (c.bank, -x.net_paise)' }, [back]);
    if (repeat.length) await db.query(`UPDATE payouts SET status = 'ready', bank_file_id = NULL, bank_reference = NULL, fail_reason = NULL WHERE id = ANY($1)`, [repeat]);
    const saved = { paid: good.length, failed: bad.length, again: repeat.length };
    if (todo.length) {
      await audit(db, { action: 'payout_results_saved', entity: 'payout_run', entityId: runId, new: { ...saved, returned: back.length, ...(one_ ? { fileId: one_.fileId } : { payouts: todo.map(x => ({ id: x.payoutId, from: now.get(x.payoutId), to: TARGET[x.result] })) }) }, reason: one_ && 'reason' in one_ ? one_.reason : undefined });
      if (good.length || bad.length) await db.query(`INSERT INTO jobs (kind, payload) VALUES ('payout_results', $1)`, [JSON.stringify({ message: 'payout_result', paid: good.map(x => x.payoutId), failed: bad.map(x => x.payoutId) })]);
    }
    const { status } = (await one<{ status: string }>(db, `UPDATE payout_runs SET status = CASE WHEN ${FINISHED} THEN 'completed' ELSE 'approved' END WHERE id = $1 RETURNING status`, [runId]))!;
    return { saved, runStatus: status };
  });
}
