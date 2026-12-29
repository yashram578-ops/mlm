import { kycBody, myKyc, sendKyc } from '@/server/kyc.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'member' }, async ({ actor }) => ({ kyc: await myKyc(actor.memberId) }));

export const POST = route({ who: 'member', body: kycBody }, async ({ actor, body }) => { await sendKyc(actor, body); return { kyc: await myKyc(actor.memberId) }; });
