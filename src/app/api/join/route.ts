import { z } from 'zod';
import { connection, slowDown } from '@/server/limits.ts';
import { addMember, agreed, language, personDetails, readReferral, requestId, sealPan } from '@/server/members.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';

const body = z.strictObject({ code: z.string().max(40), requestId, language: language.default('en'), person: personDetails, agreed,
  /** A logged-in customer joins for themselves. The new member account is linked to their shop account. */
  linkToMyAccount: z.boolean().default(false),
});

export const POST = route({ who: 'everyone', body }, async ({ actor, body, ip, audit }) => {
  if (body.linkToMyAccount && !actor?.customerId) throw new ApiError(401, 'LOGIN_NEEDED', 'Please log in to your shop account.');
  await slowDown('joinFromOnePlace', connection(ip));
  const inviter = await readReferral(body.code);
  await slowDown('joinByLink', inviter.id);
  const { pan, ...person } = body.person;
  try {
    return await addMember({ sponsorId: inviter.id, side: inviter.side, person: { ...person, pan: sealPan(pan) }, language: body.language, requestId: body.requestId, customerId: body.linkToMyAccount ? actor!.customerId! : undefined, agreedBy: 'self', audit });
  } catch (e) {
    if (e instanceof ApiError && e.code === 'CANNOT_ADD') throw new ApiError(404, 'LINK_NOT_WORKING', 'This link does not work. Please ask for a new link.');
    throw e;
  }
});
