import { route } from '@/server/route.ts';
import { teamPerson } from '@/server/team.ts';

export const GET = route({ who: 'member' }, async ({ actor, id }) => ({ person: await teamPerson(actor.memberId, actor.placeId, id) }));
