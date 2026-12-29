import { z } from 'zod';
import { lockMember, memberDetails, reason } from '@/server/admin-members.ts';
import { one, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { endSessions } from '@/server/session.ts';

const change = z.union([z.strictObject({ blocked: z.boolean(), reason }), z.strictObject({ nanoCardSent: z.literal(true) })]);

/** Blocks or unblocks a member, or notes that the nano card was sent. A blocked member cannot log in or add people, but keeps the place, so the team below is not touched. */
export const PATCH = route({ who: 'members:edit', body: change }, async ({ id, body, audit }) =>
  transaction(async db => {
    const m = await lockMember(db, id);
    if ('nanoCardSent' in body) {
      const sent = await one(db, 'UPDATE members SET nano_card_sent_at = now() WHERE id = $1 AND nano_fee_taken_at IS NOT NULL AND nano_card_sent_at IS NULL RETURNING id', [id]);
      if (sent) await audit(db, { action: 'nano_card_sent', entity: 'member', entityId: id });
      else if (!await one(db, 'SELECT 1 FROM members WHERE id = $1 AND nano_card_sent_at IS NOT NULL', [id])) throw new ApiError(409, 'CARD_NOT_PAID', 'The card can be sent after its amount was taken from a payout.');
      return { member: await memberDetails(db, id) };
    }
    if (m.blockedReason === 'red_expired') throw new ApiError(409, 'PLACE_EXPIRED', 'This person did not pay in time and lost the place. They must be added again.');
    if (body.blocked !== (m.status === 'blocked')) {
      const status = body.blocked ? 'blocked' : m.type === 'red' ? 'pending' : 'active';
      await db.query('UPDATE members SET status = $2, blocked_reason = $3 WHERE id = $1', [id, status, body.blocked ? 'by_admin' : null]);
      if (body.blocked) await endSessions(db, m.loginId);
      await audit(db, { action: body.blocked ? 'member_blocked' : 'member_unblocked', entity: 'member', entityId: id, old: { status: m.status }, new: { status }, reason: body.reason });
    }
    return { member: await memberDetails(db, id) };
  }));
