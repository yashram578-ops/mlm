import { z } from 'zod';
import { pool, rows } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { inside, newestByName, PAGE } from '@/server/team.ts';

const query = z.object({ search: z.string().trim().max(100).default(''), blocked: z.enum(['true', 'false']).optional(), before: z.coerce.number().int().positive().optional() })
  .refine(q => q.search.length === 0 || q.search.length >= 3, { path: ['search'], message: 'Type at least 3 letters or numbers.' });

/** Search by mobile number or name. The newest customers come first. */
export const GET = route({ who: 'retail_customers:view', query }, async ({ query: q }) => {
  const isMobile = /^\d{10}$/.test(q.search);
  const filters: [string, unknown][] = [['c.id < ?', q.before], ['c.is_blocked = ?', q.blocked],        // "before" stays first, so it is always $1
    [isMobile ? 'c.mobile = ?' : 'c.full_name ILIKE ?', q.search ? (isMobile ? q.search : inside(q.search)) : undefined]];
  const used = filters.filter(([, v]) => v !== undefined);
  const load = (from: string) => rows<{ id: number }>(pool, `SELECT c.id, c.full_name AS name, c.mobile, c.email, c.is_blocked AS "isBlocked", c.created_at AS "createdAt" FROM ${from} c
    ${used.length ? 'WHERE ' + used.map(([sql], i) => sql.replace('?', `$${i + 1}`)).join(' AND ') : ''} ORDER BY c.id DESC LIMIT ${PAGE + 1}`, used.map(([, v]) => v));
  const list = await (q.search && !isMobile ? newestByName('customers', q.before ? '$1' : null, load) : load('customers'));
  const customers = list.slice(0, PAGE);
  return { customers, next: list.length > PAGE ? customers.at(-1)!.id : null };
});
