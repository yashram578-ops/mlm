import { createHash, randomBytes } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { pool, type Db } from './db.ts';
import type { Permission } from './permissions.ts';

export type Kind = 'admin' | 'member' | 'customer';
export const COOKIE = 'almighty_session';
/** Keeps the admin's own login while they look at a member's panel. */
export const ADMIN_COOKIE = 'almighty_admin';
const MINUTE = 60;
/** Logged out after this many seconds without activity. */
const IDLE: Record<Kind, number> = { admin: 30 * MINUTE, member: 30 * 24 * 60 * MINUTE, customer: 30 * 24 * 60 * MINUTE };
const REFRESH: Record<Kind, number> = { admin: MINUTE, member: 60 * MINUTE, customer: 60 * MINUTE };

const digest = (token: string) => createHash('sha256').update(token).digest();

export type Actor = {
  sessionId: number; loginId: number; loginName: string; kind: Kind; name: string;
  mustChangePassword: boolean; adminId: number | null; memberId: number | null; customerId: number | null;
  email: string | null; isSuper: boolean; permissions: Permission[]; language: string | null; memberType: string | null;
  placeId: number | null; switchAdminId: number | null;
};

export const can = (actor: Actor, permission: Permission) => actor.kind === 'admin' && (actor.isSuper || actor.permissions.includes(permission));

export async function startSession(db: Db, loginId: number, kind: Kind, device: string | null, ip: string | null, switchAdminId?: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');   // only its fingerprint is saved
  await db.query(
    `INSERT INTO sessions (login_id, token_hash, device, ip, expires_at, switch_admin_id) VALUES ($1, $2, $3, $4, now() + $5 * interval '1 second', $6)`,
    [loginId, digest(token), device, ip, IDLE[switchAdminId ? 'admin' : kind], switchAdminId ?? null]);
  return token;
}

/** Finds who is logged in. Blocked people and switched-off admins are refused on every request. */
export async function findActor(token: string | undefined): Promise<Actor | undefined> {
  if (!token || token.length > 100) return undefined;
  // With a name, PostgreSQL works out the way to find it only once for each connection. Every request needs this.
  const a = (await pool.query<Actor & { stale: number; allowed: boolean }>({ name: 'who-is-it', values: [digest(token)], text: `
    SELECT s.id AS "sessionId", l.id AS "loginId", l.login_name AS "loginName", l.kind,
           coalesce(a.full_name, m.full_name, c.full_name) AS name, l.must_change_password AND s.switch_admin_id IS NULL AS "mustChangePassword",
           a.id AS "adminId", m.id AS "memberId", c.id AS "customerId", coalesce(a.is_super, false) AS "isSuper", coalesce(a.email, c.email) AS email,
           m.language, m.type AS "memberType", m.place_id AS "placeId", s.switch_admin_id AS "switchAdminId",
           ARRAY(SELECT module_code || ':' || action FROM admin_permissions WHERE admin_id = a.id ORDER BY 1) AS permissions,
           extract(epoch FROM now() - s.last_seen_at)::int AS stale,
           CASE l.kind WHEN 'admin' THEN a.is_active WHEN 'member' THEN m.status <> 'blocked' ELSE NOT c.is_blocked END
             AND (s.switch_admin_id IS NULL OR EXISTS (SELECT 1 FROM admins sa WHERE sa.id = s.switch_admin_id AND sa.is_active AND (sa.is_super OR EXISTS (
               SELECT 1 FROM admin_permissions WHERE admin_id = sa.id AND module_code = 'members' AND action = 'switch_login')))) AS allowed
    FROM sessions s JOIN logins l ON l.id = s.login_id
    LEFT JOIN admins a ON a.login_id = l.id LEFT JOIN members m ON m.login_id = l.id LEFT JOIN customers c ON c.login_id = l.id
    WHERE s.token_hash = $1 AND s.ended_at IS NULL AND s.expires_at > now()` })).rows[0];
  if (!a?.allowed) return undefined;
  const kind = a.switchAdminId ? 'admin' : a.kind;           // an admin in a member's panel keeps the admin time limit
  if (a.stale >= REFRESH[kind]) {
    await pool.query(`UPDATE sessions SET last_seen_at = now(), expires_at = now() + $2 * interval '1 second' WHERE id = $1 AND ended_at IS NULL`,
      [a.sessionId, IDLE[kind]]);
  }
  const { stale: _s, allowed: _a, ...actor } = a;
  return actor;
}

const secure = () => process.env.NODE_ENV === 'production' && process.env.INSECURE_COOKIE !== '1';
/** An admin's cookie ends with the browser. The real time limit is always checked on the server. */
export function setLogin(res: NextResponse, token: string, kind: Kind, name = COOKIE) {
  res.cookies.set(name, token, { httpOnly: true, sameSite: 'lax', secure: secure(), path: '/', maxAge: kind === 'admin' ? undefined : 365 * 24 * 3600 });
}
export const setLanguage = (res: NextResponse, language: string) => res.cookies.set('language', language, { sameSite: 'lax', secure: secure(), path: '/', maxAge: 365 * 24 * 3600 });

export const endSessions = (db: Db, loginId: number, exceptSession = 0) =>
  db.query('UPDATE sessions SET ended_at = now() WHERE login_id = $1 AND ended_at IS NULL AND id <> $2', [loginId, exceptSession]);
