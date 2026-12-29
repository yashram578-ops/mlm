import { kycQuery, listKyc } from '@/server/kyc.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'kyc:view', query: kycQuery }, async ({ query }) => listKyc(query));
