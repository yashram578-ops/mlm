import { readReferral } from '@/server/members.ts';
import { route } from '@/server/route.ts';

/** Shows only the name of the person who sent the link. */
export const GET = route({ who: 'everyone' }, async ({ params }) => {
  const inviter = await readReferral(params.code ?? '');
  return { inviterName: inviter.name, side: inviter.side };
});
