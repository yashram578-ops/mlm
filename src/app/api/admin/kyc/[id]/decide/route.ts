import { decideKyc, kycDecision } from '@/server/kyc.ts';
import { route } from '@/server/route.ts';

export const POST = route({ who: 'kyc:approve', body: kycDecision }, async ({ actor, id, body, audit }) => ({ request: await decideKyc(id, body, actor.adminId, audit) }));
