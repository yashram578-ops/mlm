import { home } from '@/server/earnings.ts';
import { route } from '@/server/route.ts';
import { languageOf } from '@/server/shop.ts';

export const GET = route({ who: 'member' }, async ({ req, actor }) => ({ home: await home(actor.memberId, languageOf(req, actor)) }));
