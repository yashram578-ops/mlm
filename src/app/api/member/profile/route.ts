import { one, pool } from '@/server/db.ts';
import { joiningRules } from '@/server/members.ts';
import { route } from '@/server/route.ts';

type Profile = { type: string; mrpTotalPaise: number };

/** View only. Members cannot change their profile; an admin with permission corrects it. */
export const GET = route({ who: 'member' }, async ({ actor }) => {
  const m = await one<Profile>(pool, `
    SELECT m.member_code AS code, m.full_name AS name, m.date_of_birth AS "dateOfBirth", m.mobile, m.email, 'XXXXXX' || m.pan_last4 AS pan,
      m.type, m.status, m.language, m.joined_at AS "joinedAt", s.member_code AS "sponsorCode", s.full_name AS "sponsorName",
      CASE WHEN m.type = 'red' THEN m.red_expires_on END AS "payBefore",
      CASE WHEN m.type = 'red' THEN greatest(0, m.red_expires_on - (now() AT TIME ZONE 'Asia/Kolkata')::date + 1) END AS "daysLeftToPay",
      CASE WHEN m.type = 'orange' THEN m.upgrade_deadline END AS "upgradeBefore", m.mrp_total_paise AS "mrpTotalPaise",
      m.level_no AS "levelNo", m.total_pairs AS "totalPairs", m.nano_achieved_at IS NOT NULL AS "isNano",
      coalesce((SELECT status FROM kyc_requests k WHERE k.member_id = m.id AND status <> 'replaced' ORDER BY id DESC LIMIT 1), 'not_sent') AS "kycStatus"
    FROM members m LEFT JOIN members s ON s.id = m.sponsor_id WHERE m.id = $1`, [actor.memberId]);
  const rules = await joiningRules(pool);
  const more = (target: number | undefined) => target === undefined ? null : Math.max(0, target - m!.mrpTotalPaise);
  return { profile: { ...m, neededForOrangePaise: m!.type === 'red' ? more(rules?.orangePaise) : 0, neededForGreenPaise: m!.type === 'green' ? 0 : more(rules?.greenPaise) } };
});
