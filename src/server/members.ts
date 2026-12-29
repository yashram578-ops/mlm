import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { one, pool, transaction, type Db } from './db.ts';
import { ApiError, notFound, brokenRule } from './errors.ts';
import { checkPassword, hashPassword, ONE_TIME_HOURS, ONE_TIME_LETTERS } from './password.ts';
import { todayInIndia } from './plans.ts';
import type { Audit } from './route.ts';
import { encrypt, fingerprint } from './secret.ts';
import { nearestPlace, sideInTeam, type Side } from './tree.ts';

// ----- What is typed -----

const yearsAgo = (years: number) => { const [y, rest] = [todayInIndia().slice(0, 4), todayInIndia().slice(4)]; return `${Number(y) - years}${rest}`; };
export const personFields = {
  fullName: z.string().trim().transform(n => n.replace(/\s+/g, ' ')).pipe(z.string().min(2, 'Type the full name.').max(100).regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u, 'Use only letters in the name.')),
  dateOfBirth: z.iso.date('Type a correct date of birth.').refine(d => d <= yearsAgo(18), 'The person must be 18 or older.').refine(d => d > yearsAgo(120), 'Type a correct date of birth.'),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Type a correct 10-digit mobile number.'),
  // The 4th letter is P for a person. Company PANs cannot join.
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{3}P[A-Z]\d{4}[A-Z]$/, 'Type a correct PAN, such as ABCPD1234F.'),
};
export const personDetails = z.strictObject(personFields);
/** The tick "I have read the member rules and I agree". Nobody is added without it. */
export const agreed = z.literal(true, 'Please read the rules and tick the box.');
export const sideField = z.enum(['L', 'R'], 'Choose left or right.');
export const requestId = z.uuid('A request number is needed.').toLowerCase();
export const language = z.enum(['en', 'hi', 'gu']);
export const memberId = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export type Pan = { hash: Buffer; encrypted: Buffer; last4: string };
export const panHash = (pan: string) => fingerprint('pan', pan);
export const sealPan = (pan: string): Pan => ({ hash: panHash(pan), encrypted: encrypt(pan), last4: pan.slice(-4) });
export type Person = { fullName: string; dateOfBirth: string; mobile: string; pan: Pan };

// ----- Settings in use today -----

export type JoiningRules = { greenPaise: number; orangePaise: number; redDays: number; perPan: number; perMobile: number };
export async function joiningRules(db: Db): Promise<JoiningRules | undefined> {
  return one<JoiningRules>(db, `SELECT green_joining_paise AS "greenPaise", orange_min_paise AS "orangePaise", red_valid_days AS "redDays",
      max_accounts_per_pan AS "perPan", max_accounts_per_mobile AS "perMobile"
    FROM plan_versions WHERE status = 'active' AND effective_from <= $1 ORDER BY effective_from DESC LIMIT 1`, [todayInIndia()]);
}
const closed = () => new ApiError(409, 'JOINING_CLOSED', 'Joining has not started yet. The income settings are not active.');

// ----- Limits for each PAN and mobile number -----

const mobileFull = (n: number) => new ApiError(409, 'MOBILE_FULL', `This mobile number already has ${n} accounts. Use another number.`);
const panFull = (n: number) => new ApiError(409, 'PAN_FULL', `This PAN already has ${n} accounts.`);

export async function checkLimits(db: Db, mobile?: string, pan?: string): Promise<void> {
  const rules = await joiningRules(db);
  if (!rules) throw closed();
  const used = async (column: 'mobile' | 'pan_hash', value: unknown) =>
    (await one<{ n: number }>(db, `SELECT count(*)::int AS n FROM members WHERE ${column} = $1 AND blocked_reason IS DISTINCT FROM 'red_expired'`, [value]))!.n;
  if (mobile && await used('mobile', mobile) >= rules.perMobile) throw mobileFull(rules.perMobile);
  if (pan && await used('pan_hash', panHash(pan)) >= rules.perPan) throw panFull(rules.perPan);
}

/** Turns a rule that the database refused into a clear message. */
export function memberProblem(e: unknown): unknown {
  if (!(e instanceof Error) || e instanceof ApiError) return e;
  const count = Number(e.message.match(/already has (\d+) accounts/)?.[1] ?? 0);
  if (e.message.startsWith('this PAN')) return panFull(count);
  if (e.message.startsWith('this mobile number')) return mobileFull(count);
  if (e.message.includes('no active plan')) return closed();
  return e;
}

// ----- Adding a new person -----

type Added = {
  member: { id: number; code: string; name: string; type: string; side: Side; parentName: string; redExpiresOn: string };
  /** Shown once to give to the new person. Empty when they have already used it. */
  oneTimePassword: string | null; validHours: number;
};
type Request = { sponsorId: number; side: Side; parentId?: number; person: Person; language: string; requestId: string; customerId?: number; agreedBy: 'self' | 'sponsor'; audit: (db: Db, entry: Audit) => Promise<void> };

/**
 * The password comes from the request number and our secret key. So when the same request arrives
 * twice (a double tap, or the network dropped), the same person and the same password come back.
 */
const passwordFor = (request: string) => [...fingerprint('one-time-password', request).subarray(0, 10)].map(b => ONE_TIME_LETTERS[b % ONE_TIME_LETTERS.length]).join('');

const taken = () => new ApiError(409, 'PLACE_TAKEN', 'This place was just taken.');
const TRIES = 10;

export async function addMember(r: Request): Promise<Added> {
  const before = await sameRequest(r);
  if (before) return before;
  const oneTimePassword = passwordFor(r.requestId), hash = await hashPassword(oneTimePassword);
  for (let attempt = 1; ; attempt++) {
    try {
      const member = await transaction(db => saveMember(db, r, hash));
      return { member, oneTimePassword, validHours: ONE_TIME_HOURS };
    } catch (e) {
      // The first tap of a double tap may have just been saved, and then its own place or limit stops the second one.
      const same = await sameRequest(r);
      if (same) return same;
      const rule = brokenRule(e);
      const placeGone = rule === 'members_place_id_key' || (e instanceof ApiError && e.code === 'PLACE_TAKEN');
      const waited = e instanceof Error && 'code' in e && e.code === '40P01';        // two savings waited for each other
      if ((waited || (placeGone && r.parentId === undefined)) && attempt < TRIES) continue;
      if (placeGone) throw await takenWithNearest(r);
      throw memberProblem(e);
    }
  }
}

async function saveMember(db: Db, r: Request, passwordHash: string): Promise<Added['member']> {
  // People joining with the same link go one after another, so each gets the next place at once.
  if (r.parentId === undefined) await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`join:${r.sponsorId}:${r.side}`]);
  const rules = await joiningRules(db);
  if (!rules) throw closed();
  const sponsor = await one<{ placeId: number }>(db, `SELECT place_id AS "placeId" FROM members WHERE id = $1 AND type <> 'red' AND status <> 'blocked' FOR SHARE`, [r.sponsorId]);
  if (!sponsor) throw new ApiError(409, 'CANNOT_ADD', 'This member cannot add people now.');
  const where = r.parentId === undefined ? await nearestPlace(db, sponsor.placeId, r.side) : await chosenPlace(db, sponsor.placeId, r.parentId, r.side);
  if (!where) throw noPlace();

  const place = await one<{ id: number }>(db, `INSERT INTO tree_places (parent_id, side) VALUES ($1, $2) ON CONFLICT (parent_id, side) DO NOTHING RETURNING id`, [where.parentPlaceId, where.side])
    ?? await one<{ id: number }>(db, `SELECT id FROM tree_places p WHERE parent_id = $1 AND side = $2 AND NOT EXISTS (SELECT 1 FROM members WHERE place_id = p.id)`, [where.parentPlaceId, where.side]);
  if (!place) throw taken();

  const { loginId, code } = await newLogin(db, passwordHash);
  const p = r.person;
  const made = await one<Omit<Added['member'], 'side' | 'parentName'>>(db, `
    INSERT INTO members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, language, red_expires_on, request_id, customer_id, agreed_at, agreed_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::date + $13::int - 1, $14, $15, now(), $16)
    RETURNING id, member_code AS code, full_name AS name, type, red_expires_on AS "redExpiresOn"`,
    [code, loginId, r.sponsorId, place.id, p.fullName, p.dateOfBirth, p.mobile, p.pan.hash, p.pan.encrypted, p.pan.last4, r.language, todayInIndia(), rules.redDays, r.requestId, r.customerId ?? null, r.agreedBy]);
  await r.audit(db, { action: 'member_added', entity: 'member', entityId: made!.id, new: { code, sponsorId: r.sponsorId, parentId: where.parentId, side: where.side, byLink: r.parentId === undefined } });
  return { ...made!, side: where.side, parentName: where.parentName };
}

async function chosenPlace(db: Db, sponsorPlace: number, parentId: number, side: Side) {
  const parent = await one<{ placeId: number; type: string; name: string }>(db, `SELECT place_id AS "placeId", type, full_name AS name FROM members WHERE id = $1 AND place_id IS NOT NULL`, [parentId]);
  if (!parent || !await sideInTeam(db, sponsorPlace, parent.placeId)) throw notFound('This person');
  if (parent.type === 'red') throw new ApiError(409, 'PARENT_NOT_PAID', `Nobody can be added below ${parent.name} until they pay.`);
  return { parentPlaceId: parent.placeId, parentId, parentName: parent.name, side };
}
export const noPlace = () => new ApiError(409, 'NO_PLACE', 'There is no empty place on this side now. Use the other side, or wait until someone there pays.');

/** The nearest empty place on the same side of the sponsor, so the person can be added there instead. */
async function takenWithNearest(r: Request): Promise<ApiError> {
  const rows = await one<{ sponsor: number; parent: number }>(pool, `SELECT s.place_id AS sponsor, p.place_id AS parent FROM members s, members p WHERE s.id = $1 AND p.id = $2`, [r.sponsorId, r.parentId ?? r.sponsorId]);
  const branch = rows ? await sideInTeam(pool, rows.sponsor, rows.parent) : undefined;
  const nearest = rows && branch ? await nearestPlace(pool, rows.sponsor, branch === 'me' ? r.side : branch) : undefined;
  return new ApiError(409, 'PLACE_TAKEN', 'This place was just taken.', { nearest: nearest ? { parentId: nearest.parentId, parentName: nearest.parentName, side: nearest.side } : null });
}

async function sameRequest(r: Request): Promise<Added | undefined> {
  const m = await one<Added['member'] & { sponsorId: number; mobile: string; panHash: Buffer; hash: string; unused: boolean }>(pool, `
    SELECT m.id, m.member_code AS code, m.full_name AS name, m.type, t.side, p.full_name AS "parentName", m.red_expires_on AS "redExpiresOn",
           m.sponsor_id AS "sponsorId", m.mobile, m.pan_hash AS "panHash", l.password_hash AS hash,
           l.must_change_password AND l.one_time_expires_at > now() AS unused
    FROM members m JOIN logins l ON l.id = m.login_id LEFT JOIN tree_places t ON t.id = m.place_id LEFT JOIN members p ON p.place_id = t.parent_id
    WHERE m.request_id = $1`, [r.requestId]);
  if (!m) return undefined;
  if (m.sponsorId !== r.sponsorId || m.mobile !== r.person.mobile || !m.panHash.equals(r.person.pan.hash)) {
    throw new ApiError(409, 'REQUEST_USED', 'This request was already used for another person. Please start again.');
  }
  const password = passwordFor(r.requestId), works = m.unused && await checkPassword(password, m.hash);
  return { member: { id: m.id, code: m.code, name: m.name, type: m.type, side: m.side, parentName: m.parentName, redExpiresOn: m.redExpiresOn }, oneTimePassword: works ? password : null, validHours: ONE_TIME_HOURS };
}

/** Member IDs are random, so nobody can guess the next one or count our members. */
export async function newLogin(db: Db, passwordHash: string): Promise<{ loginId: number; code: string }> {
  for (let i = 0; i < 200; i++) {
    const code = `ALM${randomInt(1_000_000, 10_000_000)}`;
    const login = await one<{ id: number }>(db, `INSERT INTO logins (kind, login_name, password_hash, must_change_password, one_time_expires_at)
      VALUES ('member', $1, $2, true, now() + $3 * interval '1 hour') ON CONFLICT (kind, login_name) DO NOTHING RETURNING id`, [code.toLowerCase(), passwordHash, ONE_TIME_HOURS]);
    if (login) return { loginId: login.id, code };
  }
  throw new Error('no free member ID was found');
}

// ----- Referral links -----

const linkCheck = (numbers: string, side: string) => fingerprint('referral-link', numbers + side).toString('hex').slice(0, 12);
/** For example 1234567L-3fa91c0b77de. The last part proves that we made the link. */
export const referralCode = (memberCode: string, side: Side) => { const n = memberCode.slice(3); return `${n}${side}-${linkCheck(n, side)}`; };

export type Inviter = { id: number; name: string; language: string; side: Side; placeId: number };
export async function readReferral(code: string): Promise<Inviter> {
  const m = code.match(/^(\d{7})([LR])-([0-9a-f]{12})$/);
  const inviter = m && linkCheck(m[1]!, m[2]!) === m[3]
    ? await one<Omit<Inviter, 'side'>>(pool, `SELECT id, full_name AS name, language, place_id AS "placeId" FROM members WHERE member_code = $1 AND type <> 'red' AND status <> 'blocked'`, [`ALM${m[1]}`])
    : undefined;
  if (!inviter) throw new ApiError(404, 'LINK_NOT_WORKING', 'This link does not work. Please ask for a new link.');
  return { ...inviter, side: m![2] as Side };
}
