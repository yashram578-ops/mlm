import { z } from 'zod';
import { one, pool } from '@/server/db.ts';
import { slowDown } from '@/server/limits.ts';
import { addMember, agreed, language, memberId, personDetails, requestId, sealPan, sideField, type Person } from '@/server/members.ts';
import { route } from '@/server/route.ts';
import { listDirect, listTeam, searchTeam } from '@/server/team.ts';

const query = z.object({ list: z.enum(['all', 'direct']).default('all'), type: z.enum(['red', 'orange', 'green']).optional(), side: sideField.optional(), after: z.coerce.number().int().positive().optional(),
  search: z.string().trim().min(3, 'Type at least 3 letters or numbers.').max(100).optional() })
  .refine(q => q.list === 'all' || !q.side, { path: ['side'], message: 'The side works only with the full list.' })
  .refine(q => !q.search || (!q.type && !q.side && !q.after && q.list === 'all'), { path: ['search'], message: 'Search always looks in the whole team.' });

export const GET = route({ who: 'member', query }, async ({ actor, query: q }) =>
  q.search ? { people: await searchTeam(actor.placeId, q.search), next: null }
    : q.list === 'direct' ? listDirect(actor.memberId, q.type, q.after)
    : listTeam(actor.memberId, actor.placeId, q));

const body = z.strictObject({
  requestId, parentId: memberId, side: sideField, language: language.optional(), agreed,
  /** Another account for the sponsor. Their own saved details are used, so nothing private is sent. */
  forMyself: z.boolean().default(false), person: personDetails.optional(),
}).refine(b => b.forMyself !== (b.person !== undefined), { path: ['person'], message: 'Fill in the details of the new person.' });

export const POST = route({ who: 'paidMember', body }, async ({ actor, body: b, audit }) => {
  await slowDown('addMember', actor.memberId);
  let person: Person;
  if (b.person) person = { ...b.person, pan: sealPan(b.person.pan) };
  else {
    const me = (await one<Omit<Person, 'pan'> & Person['pan']>(pool, `SELECT full_name AS "fullName", date_of_birth AS "dateOfBirth", mobile, pan_hash AS hash, pan_encrypted AS encrypted, pan_last4 AS last4
      FROM members WHERE id = $1`, [actor.memberId]))!;
    person = { fullName: me.fullName, dateOfBirth: me.dateOfBirth, mobile: me.mobile, pan: { hash: me.hash, encrypted: me.encrypted, last4: me.last4 } };
  }
  return addMember({ sponsorId: actor.memberId, parentId: b.parentId, side: b.side, person, language: b.language ?? actor.language ?? 'en', requestId: b.requestId, agreedBy: b.forMyself ? 'self' : 'sponsor', audit });
});
