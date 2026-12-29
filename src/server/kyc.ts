import { z } from 'zod';
import { reason } from './admin-members.ts';
import { one, pool, rows, transaction, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { memberId, personFields } from './members.ts';
import type { Audit } from './route.ts';
import { decrypt, encrypt, fingerprint } from './secret.ts';
import type { Actor } from './session.ts';
import { asMemberCode, PAGE } from './team.ts';

type Save = (db: Db, e: Audit) => Promise<void>;
const PARTS = ['pan', 'aadhaar', 'bank', 'nominee'] as const;

/** The last number of every Aadhaar is a check number, so most typing mistakes are found here (Verhoeff). */
export function isAadhaar(n: string): boolean {
  if (!/^[2-9]\d{11}$/.test(n)) return false;
  const turn = (a: number, b: number) => a < 5 ? b < 5 ? (a + b) % 5 : 5 + (a + b) % 5 : b < 5 ? 5 + (a - b) % 5 : (a - b + 5) % 5, mix = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4];
  let c = 0;
  [...n].reverse().forEach((digit, i) => { let p = Number(digit); for (let k = 0; k < i % 8; k++) p = mix[p]!; c = turn(c, p); });
  return c === 0;
}

const digits = (text: string) => text.replace(/[\s-]/g, ''), file = z.int().positive();
/** After a rejection only the wrong parts are sent again. The other parts stay as they were. */
export const kycBody = z.strictObject({
  panFileId: file, aadhaar: z.string().transform(digits).refine(isAadhaar, 'This Aadhaar number is not correct. Check the 12 digits.'), aadhaarFrontFileId: file, aadhaarBackFileId: file,
  bankHolder: personFields.fullName, bankName: z.string().trim().min(2, 'Type the name of the bank.').max(100), bankAccount: z.string().transform(digits).pipe(z.string().regex(/^\d{9,18}$/, 'Type a correct account number, 9 to 18 digits.')),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Type a correct IFSC, such as SBIN0001234.'), passbookFileId: file,
  nomineeName: personFields.fullName, nomineeRelation: z.enum(['father', 'mother', 'husband', 'wife', 'son', 'daughter', 'brother', 'sister', 'other']),
}).partial();

type Saved = { id: number; status: 'pending' | 'approved' | 'rejected'; rejectReason: string | null; wrongParts: string[]; sentAt: Date; reviewedAt: Date | null; aadhaar: Buffer; aadhaarLast4: string; bankHolder: string; bankName: string; account: Buffer; accountLast4: string; accountHash: Buffer;
  ifsc: string; panFileId: number; aadhaarFrontFileId: number; aadhaarBackFileId: number; passbookFileId: number; nomineeName: string; nomineeRelation: string };
const KYC = `k.id, k.status, k.reject_reason AS "rejectReason", k.reject_parts AS "wrongParts", k.created_at AS "sentAt", k.reviewed_at AS "reviewedAt", k.aadhaar_encrypted AS aadhaar, k.aadhaar_last4 AS "aadhaarLast4", k.bank_holder AS "bankHolder", k.bank_name AS "bankName",
  k.bank_account_encrypted AS account, k.bank_account_last4 AS "accountLast4", k.bank_account_hash AS "accountHash", k.ifsc, k.pan_file_id AS "panFileId", k.aadhaar_front_file_id AS "aadhaarFrontFileId", k.aadhaar_back_file_id AS "aadhaarBackFileId",
  k.passbook_file_id AS "passbookFileId", k.nominee_name AS "nomineeName", k.nominee_relation AS "nomineeRelation"`;
const latest = (db: Db, id: number) => one<Saved>(db, `SELECT ${KYC} FROM kyc_requests k WHERE k.member_id = $1 AND k.status <> 'replaced' ORDER BY k.id DESC LIMIT 1`, [id]);

/** Money that waits until the KYC is approved. */
export const heldPaise = async (id: number) => (await one<{ n: number }>(pool, `SELECT coalesce(sum(p.net_paise), 0)::bigint AS n FROM payouts p JOIN payout_runs r ON r.id = p.run_id AND r.status IN ('approved', 'completed') WHERE p.member_id = $1 AND p.status = 'held'`, [id]))!.n;

/** Numbers are partly hidden, also for the member. */
export async function myKyc(id: number) {
  const [m, k, held] = await Promise.all([one<{ name: string; pan: string }>(pool, `SELECT full_name AS name, 'XXXXXX' || pan_last4 AS pan FROM members WHERE id = $1`, [id]), latest(pool, id), heldPaise(id)]);
  const { id: _i, aadhaar: _a, account: _b, accountHash: _h, aadhaarLast4, accountLast4, status, rejectReason, wrongParts, sentAt, reviewedAt, ...details } = k ?? {} as Saved;
  return { ...m!, status: status ?? 'not_sent', rejectReason: rejectReason ?? null, wrongParts: wrongParts ?? [], sentAt: sentAt ?? null, reviewedAt: reviewedAt ?? null, heldPaise: held, details: k ? { ...details, aadhaar: `XXXX XXXX ${aadhaarLast4}`, bankAccount: `XXXXXX${accountLast4}` } : null };
}

export async function sendKyc(actor: Actor & { memberId: number }, b: z.output<typeof kycBody>): Promise<void> {
  if (actor.memberType === 'red') throw new ApiError(409, 'PAY_FIRST', 'Buy products first. Then send your papers.');
  await transaction(async db => {
    await one(db, 'SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [actor.memberId]);            // a double tap waits here
    const old = await latest(db, actor.memberId);
    if (old?.status === 'pending') throw new ApiError(409, 'KYC_WAITING', 'Your papers are already sent. We are checking them.');
    if (old?.status === 'approved') throw new ApiError(409, 'KYC_LOCKED', 'Your details are approved and locked. Please contact support for a correction.');
    const v = { panFileId: b.panFileId ?? old?.panFileId, aadhaarFrontFileId: b.aadhaarFrontFileId ?? old?.aadhaarFrontFileId, aadhaarBackFileId: b.aadhaarBackFileId ?? old?.aadhaarBackFileId, passbookFileId: b.passbookFileId ?? old?.passbookFileId,
      bankHolder: b.bankHolder ?? old?.bankHolder, bankName: b.bankName ?? old?.bankName, ifsc: b.ifsc ?? old?.ifsc, nomineeName: b.nomineeName ?? old?.nomineeName, nomineeRelation: b.nomineeRelation ?? old?.nomineeRelation,
      aadhaar: b.aadhaar ?? (old && decrypt(old.aadhaar)), bankAccount: b.bankAccount ?? (old && decrypt(old.account)) };
    const missing = Object.entries(v).filter(([, x]) => x === undefined).map(([field]) => ({ field, message: 'This is needed.' }));
    if (missing.length) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: missing });
    const papers = [v.panFileId!, v.aadhaarFrontFileId!, v.aadhaarBackFileId!, v.passbookFileId!];
    const mine = await rows(db, `SELECT id FROM files WHERE id = ANY($1) AND purpose = 'kyc' AND uploaded_by = $2`, [papers, actor.loginId]);
    if (new Set(papers).size < 4 || mine.length < 4) throw new ApiError(400, 'PHOTO_NOT_FOUND', 'Upload a separate photo of each paper.');
    await db.query(`INSERT INTO kyc_requests (member_id, aadhaar_encrypted, aadhaar_last4, bank_holder, bank_name, bank_account_encrypted, bank_account_last4, bank_account_hash, ifsc, pan_file_id, aadhaar_front_file_id, aadhaar_back_file_id, passbook_file_id, nominee_name, nominee_relation)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`, [actor.memberId, encrypt(v.aadhaar!), v.aadhaar!.slice(-4), v.bankHolder, v.bankName, encrypt(v.bankAccount!), v.bankAccount!.slice(-4), fingerprint('bank-account', v.ifsc!.slice(0, 4) + v.bankAccount!), v.ifsc, ...papers, v.nomineeName, v.nomineeRelation]);
  });
}

// ----- For staff -----

export const kycQuery = z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional(), search: z.string().trim().regex(/^$|^(alm)?\d{7}$|^\d{10}$/i, 'Type a member ID or a mobile number.').default(''), from: memberId.optional() });
/** The people who have waited longest come first. Finished ones are shown newest first. */
export async function listKyc(q: z.output<typeof kycQuery>) {
  const status = q.status ?? (q.search ? null : 'pending'), code = asMemberCode(q.search), oldest = status === 'pending';
  const list = await rows<{ id: number }>(pool, `SELECT k.id, k.status, k.created_at AS "sentAt", k.reviewed_at AS "reviewedAt", a.full_name AS "reviewedBy", m.id AS "memberId", m.member_code AS code, m.full_name AS name, m.mobile, m.type
    FROM kyc_requests k JOIN members m ON m.id = k.member_id LEFT JOIN admins a ON a.id = k.reviewed_by
    WHERE ($1::text IS NULL OR k.status = $1) AND ($2::bigint IS NULL OR k.id ${oldest ? '>' : '<'} $2) ${q.search ? `AND k.member_id = ANY(ARRAY(SELECT id FROM members WHERE ${code ? 'member_code' : 'mobile'} = $3))` : ''}
    ORDER BY k.id ${oldest ? 'ASC' : 'DESC'} LIMIT ${PAGE + 1}`, [status, q.from ?? null, ...(q.search ? [code ?? q.search] : [])]);
  return { requests: list.slice(0, PAGE), next: list.length > PAGE ? list[PAGE - 1]!.id : null };
}

const letters = (name: string) => name.toLowerCase().replace(/[^\p{L}]/gu, '');
/** Staff compare the papers with the full numbers. That is why every opening is written to the activity log. */
export async function openKyc(id: number, audit: Save) {
  const k = await one<Saved & { memberId: number; code: string; name: string; dateOfBirth: string; mobile: string; type: string; pan: Buffer; panHash: Buffer; reviewedBy: string | null }>(pool, `SELECT ${KYC}, m.id AS "memberId", m.member_code AS code, m.full_name AS name, m.date_of_birth AS "dateOfBirth", m.mobile, m.type, m.pan_encrypted AS pan, m.pan_hash AS "panHash", a.full_name AS "reviewedBy"
    FROM kyc_requests k JOIN members m ON m.id = k.member_id LEFT JOIN admins a ON a.id = k.reviewed_by WHERE k.id = $1`, [id]);
  if (!k) throw notFound('This request');
  const { pan, panHash, aadhaar, account, accountHash, aadhaarLast4: _a, accountLast4: _b, ...shown } = k, other = 'm.id, m.member_code AS code, m.full_name AS name, m.type, m.status';
  const [samePan, sameBank, earlier, held] = await Promise.all([
    rows(pool, `SELECT ${other} FROM members m WHERE m.pan_hash = $1 AND m.id <> $2 ORDER BY m.id`, [panHash, k.memberId]),
    rows(pool, `SELECT DISTINCT ${other} FROM kyc_requests x JOIN members m ON m.id = x.member_id WHERE x.bank_account_hash = $1 AND m.pan_hash <> $2 AND x.status IN ('pending', 'approved') ORDER BY m.id LIMIT 50`, [accountHash, panHash]),
    rows(pool, `SELECT id, status, reject_reason AS "rejectReason", created_at AS "sentAt" FROM kyc_requests WHERE member_id = $1 AND id <> $2 ORDER BY id DESC LIMIT 20`, [k.memberId, id]), heldPaise(k.memberId)]);
  await audit(pool, { action: 'kyc_opened', entity: 'kyc', entityId: id });
  return { ...shown, pan: decrypt(pan), aadhaar: decrypt(aadhaar), bankAccount: decrypt(account), bankNameMatches: letters(k.bankHolder) === letters(k.name), heldPaise: held, accountsWithSamePan: samePan, otherPeopleWithSameBankAccount: sameBank, earlierRequests: earlier };
}

export const kycDecision = z.discriminatedUnion('decision', [z.strictObject({ decision: z.literal('approve') }), z.strictObject({ decision: z.literal('reject'), reason, wrongParts: z.array(z.enum(PARTS)).min(1, 'Choose what is wrong.').transform(p => [...new Set(p)]) })]);
/** An approved request can be rejected later too, for example when the bank refuses the account. Then the member sends the wrong part again. */
export async function decideKyc(id: number, d: z.output<typeof kycDecision>, adminId: number, audit: Save) {
  return transaction(async db => {
    const found = await one<{ memberId: number }>(db, 'SELECT member_id AS "memberId" FROM kyc_requests WHERE id = $1', [id]);
    if (!found) throw notFound('This request');
    await one(db, 'SELECT 1 FROM members WHERE id = $1 FOR NO KEY UPDATE', [found.memberId]);
    const k = (await latest(db, found.memberId))!;
    if (k.id !== id || (k.status !== 'pending' && !(k.status === 'approved' && d.decision === 'reject'))) throw new ApiError(409, 'ALREADY_DECIDED', 'This request is already decided. Please open the list again.', { status: k.id === id ? k.status : 'old' });
    const status = d.decision === 'approve' ? 'approved' : 'rejected', why = d.decision === 'reject' ? d.reason : null, parts = d.decision === 'reject' ? d.wrongParts : [];
    await db.query('UPDATE kyc_requests SET status = $2, reject_reason = $3, reject_parts = $4, reviewed_by = $5, reviewed_at = now() WHERE id = $1', [id, status, why, parts, adminId]);
    await audit(db, { action: `kyc_${status}`, entity: 'kyc', entityId: id, old: { status: k.status }, new: { status, wrongParts: parts }, reason: why ?? undefined });
    await db.query(`INSERT INTO jobs (kind, job_key, payload) VALUES ('member_message', $1, $2) ON CONFLICT (job_key) DO NOTHING`, [`kyc:${id}:${status}`, JSON.stringify({ message: `kyc_${status}`, memberId: found.memberId, ...(why && { data: { reason: why } }) })]);
    return { id, status };
  });
}
