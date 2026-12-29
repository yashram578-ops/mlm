import { memberDetails } from '@/server/admin-members.ts';
import { pool } from '@/server/db.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'members:view' }, async ({ id }) => ({ member: await memberDetails(pool, id) }));
