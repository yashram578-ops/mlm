import { dashboardFor } from '@/server/dashboard.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'dashboard:view' }, async ({ actor }) => dashboardFor(actor));
