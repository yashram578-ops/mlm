import { openKyc } from '@/server/kyc.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'kyc:view' }, async ({ id, audit }) => ({ request: await openKyc(id, audit) }));
