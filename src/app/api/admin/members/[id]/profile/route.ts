import { z } from 'zod';
import { lockMember, memberDetails, reason } from '@/server/admin-members.ts';
import { one, transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { memberId, memberProblem, personFields, sealPan } from '@/server/members.ts';
import { route } from '@/server/route.ts';

const changes = z.strictObject({ ...personFields, email: z.email('Type a correct email.').max(200).toLowerCase().nullable() }).partial();
const body = z.strictObject({ changes, reason, proofFileId: memberId });
const COLUMNS = { fullName: 'full_name', dateOfBirth: 'date_of_birth', mobile: 'mobile', email: 'email' } as const;

/** Members cannot change their own profile. Staff can, with a reason and a proof that they uploaded. */
export const PATCH = route({ who: 'members:correct_profile', body }, async ({ actor, id, body, audit }) => {
  try {
    return await transaction(async db => {
      const m = await lockMember(db, id);
      const proof = await one(db, `SELECT id FROM files WHERE id = $1 AND purpose = 'proof' AND uploaded_by = $2`, [body.proofFileId, actor.loginId]);
      if (!proof) throw new ApiError(400, 'PROOF_NEEDED', 'Upload a photo or document that proves the change.');

      const set: string[] = [], values: unknown[] = [id], before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
      const add = (column: string, value: unknown) => { values.push(value); set.push(`${column} = $${values.length}`); };
      for (const key of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
        const value = body.changes[key];
        if (value !== undefined && value !== m[key]) { add(COLUMNS[key], value); before[key] = m[key]; after[key] = value; }
      }
      if (body.changes.pan) {
        const pan = sealPan(body.changes.pan);
        if (!pan.hash.equals(m.panHash)) {
          add('pan_hash', pan.hash); add('pan_encrypted', pan.encrypted); add('pan_last4', pan.last4);
          before.pan = `XXXXXX${m.panLast4}`; after.pan = `XXXXXX${pan.last4}`;       // the full PAN never goes into the log
        }
      }
      if (!set.length) throw new ApiError(400, 'NOTHING_TO_CHANGE', 'These details are already saved.');
      await db.query(`UPDATE members SET ${set.join(', ')} WHERE id = $1`, values);
      await audit(db, { action: 'profile_corrected', entity: 'member', entityId: id, old: before, new: after, reason: body.reason, proofFileId: body.proofFileId });
      return { member: await memberDetails(db, id) };
    });
  } catch (e) { throw memberProblem(e); }
});
