import { wholeCatalogue } from '@/server/catalogue.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'products:view' }, wholeCatalogue);
