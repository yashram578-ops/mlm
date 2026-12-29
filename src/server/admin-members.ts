import { z } from 'zod';
import { one, rows, type Db } from './db.ts';
import { notFound } from './errors.ts';

export const reason = z.string().trim().min(3, 'Write the reason.').max(500);

export type LockedMember = {
  loginId: number; type: string; status: string; blockedReason: string | null; name: string;
  fullName: string; dateOfBirth: string; mobile: string; email: string | null; panHash: Buffer; panLast4: string;
};
/** Two admins changing the same member wait for each other. */
export async function lockMember(db: Db, id: number): Promise<LockedMember> {
  const m = await one<LockedMember>(db, `SELECT login_id AS "loginId", type, status, blocked_reason AS "blockedReason", full_name AS name, full_name AS "fullName",
    date_of_birth AS "dateOfBirth", mobile, email, pan_hash AS "panHash", pan_last4 AS "panLast4" FROM members WHERE id = $1 FOR NO KEY UPDATE`, [id]);
  if (!m) throw notFound('This member');
  return m;
}

export async function memberDetails(db: Db, id: number) {
  const m = await one<{ panHash: Buffer }>(db, `
    SELECT m.id, m.member_code AS code, m.full_name AS name, m.date_of_birth AS "dateOfBirth", m.mobile, m.email, 'XXXXXX' || m.pan_last4 AS pan, m.pan_hash AS "panHash",
      m.type, m.status, m.blocked_reason AS "blockedReason", m.language, m.joined_at AS "joinedAt", m.agreed_at AS "agreedAt", m.agreed_by AS "agreedBy", m.orange_at AS "orangeAt", m.green_at AS "greenAt",
      m.red_expires_on AS "payBefore", m.upgrade_deadline AS "upgradeBefore", m.mrp_total_paise AS "mrpTotalPaise", m.level_no AS "levelNo", m.total_pairs AS "totalPairs",
      m.nano_achieved_at AS "nanoAchievedAt", m.nano_fee_taken_at AS "nanoFeeTakenAt", m.nano_card_sent_at AS "nanoCardSentAt",
      (SELECT json_build_object('house', d.house, 'area', d.area, 'city', d.city, 'state', st.name, 'pincode', d.pincode) FROM addresses d JOIN states st ON st.code = d.state_code WHERE d.member_id = m.id ORDER BY d.is_default DESC, d.id DESC LIMIT 1) AS address, l.last_login_at AS "lastLoginAt", coalesce(l.locked_until > now(), false) AS "loginLocked",
      s.id AS "sponsorId", s.member_code AS "sponsorCode", s.full_name AS "sponsorName",
      p.id AS "parentId", p.member_code AS "parentCode", p.full_name AS "parentName", t.side, t.depth,
      json_build_object('members', coalesce(c.left_members, 0), 'greens', coalesce(c.left_greens, 0)) AS left,
      json_build_object('members', coalesce(c.right_members, 0), 'greens', coalesce(c.right_greens, 0)) AS right,
      coalesce((SELECT status FROM kyc_requests k WHERE k.member_id = m.id AND status <> 'replaced' ORDER BY id DESC LIMIT 1), 'not_sent') AS "kycStatus"
    FROM members m JOIN logins l ON l.id = m.login_id LEFT JOIN members s ON s.id = m.sponsor_id LEFT JOIN tree_places t ON t.id = m.place_id
    LEFT JOIN members p ON p.place_id = t.parent_id LEFT JOIN team_counts c ON c.place_id = m.place_id WHERE m.id = $1`, [id]);
  if (!m) throw notFound('This member');
  const { panHash, ...shown } = m;
  const incomes = await rows(db, 'SELECT kind, sum(amount_paise)::bigint AS "totalPaise" FROM incomes WHERE member_id = $1 AND NOT is_void GROUP BY kind ORDER BY kind', [id]);
  const orders = await rows(db, `SELECT id, order_no AS "orderNo", purpose, status, total_paise AS "totalPaise", created_at AS "createdAt" FROM orders WHERE member_id = $1 ORDER BY id DESC LIMIT 10`, [id]);
  const samePan = await rows(db, 'SELECT id, member_code AS code, full_name AS name, type, status FROM members WHERE pan_hash = $1 AND id <> $2 ORDER BY id', [panHash, id]);
  return { ...shown, incomes, latestOrders: orders, otherAccountsWithSamePan: samePan };
}
