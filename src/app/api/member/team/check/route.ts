import { z } from 'zod';
import { pool } from '@/server/db.ts';
import { slowDown } from '@/server/limits.ts';
import { checkLimits, personFields } from '@/server/members.ts';
import { route } from '@/server/route.ts';

const body = z.strictObject({ mobile: personFields.mobile.optional(), pan: personFields.pan.optional() }).refine(b => b.mobile ?? b.pan, 'Type a mobile number or a PAN.');

/** Says early that a mobile number or PAN is full. It never shows whose accounts they are. */
export const POST = route({ who: 'paidMember', body }, async ({ actor, body }) => {
  await slowDown('checkMember', actor.memberId);
  await checkLimits(pool, body.mobile, body.pan);
});
