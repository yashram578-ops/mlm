import { z } from 'zod';
import { pool, rows } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { asMemberCode, inside, newestByName, PAGE } from '@/server/team.ts';

const query = z.object({
  search: z.string().trim().max(100).default(''), type: z.enum(['red', 'orange', 'green']).optional(),
  status: z.enum(['pending', 'active', 'blocked']).optional(), nanoCard: z.enum(['waiting']).optional(), before: z.coerce.number().int().positive().optional(),
}).refine(q => q.search.length === 0 || q.search.length >= 3, { path: ['search'], message: 'Type at least 3 letters or numbers.' });

/** Search by member ID, mobile number or name. The newest members come first. */
export const GET = route({ who: 'members:view', query }, async ({ query: q }) => {
  const code = asMemberCode(q.search), isMobile = /^\d{10}$/.test(q.search), byName = q.search !== '' && !code && !isMobile;
  const filters: [string, unknown][] = [['m.id < ?', q.before], ['m.type = ?', q.type], ['m.status = ?', q.status],        // "before" stays first, so it is always $1
    [code ? 'm.member_code = ?' : isMobile ? 'm.mobile = ?' : 'm.full_name ILIKE ?', q.search ? code ?? (isMobile ? q.search : inside(q.search)) : undefined]];
  const used = filters.filter(([, v]) => v !== undefined);
  const card = q.nanoCard ? `${used.length ? 'AND' : 'WHERE'} m.nano_fee_taken_at IS NOT NULL AND m.nano_card_sent_at IS NULL` : '';           // paid for, but not sent yet
  const load = (from: string) => rows<{ id: number }>(pool, `SELECT m.id, m.member_code AS code, m.full_name AS name, m.mobile, m.type, m.status, m.blocked_reason AS "blockedReason",
      m.joined_at AS "joinedAt", s.member_code AS "sponsorCode", s.full_name AS "sponsorName"
    FROM ${from} m LEFT JOIN members s ON s.id = m.sponsor_id
    ${used.length ? 'WHERE ' + used.map(([sql], i) => sql.replace('?', `$${i + 1}`)).join(' AND ') : ''} ${card}
    ORDER BY m.id DESC LIMIT ${PAGE + 1}`, used.map(([, v]) => v));
  const list = await (byName ? newestByName('members', q.before ? '$1' : null, load) : load('members'));
  const members = list.slice(0, PAGE);
  return { members, next: list.length > PAGE ? members.at(-1)!.id : null };
});
