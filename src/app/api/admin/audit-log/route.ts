import { z } from 'zod';
import { pool, rows } from '@/server/db.ts';
import { route } from '@/server/route.ts';

const number = z.coerce.number().int().positive(), word = z.string().max(60);
const query = z.object({ adminId: number.optional(), entity: word.optional(), entityId: word.optional(), action: word.optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), before: number.optional() });
const PAGE = 50;

export const GET = route({ who: 'audit:view', query }, async ({ query: q }) => {
  const filters: [string, unknown][] = [
    ['g.admin_id = ?', q.adminId], ['g.entity = ?', q.entity], ['g.entity_id = ?', q.entityId], ['g.action = ?', q.action], ['g.id < ?', q.before],
    [`g.happened_at >= (?::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`, q.from], [`g.happened_at < (?::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'`, q.to]];
  const used = filters.filter(([, v]) => v !== undefined);
  const list = await rows<{ id: number }>(pool, `SELECT g.id, g.happened_at AS "happenedAt", g.admin_id AS "adminId", a.full_name AS "adminName", g.action, g.entity,
      g.entity_id AS "entityId", g.old_values AS old, g.new_values AS new, g.reason, host(g.ip) AS ip
    FROM audit_log g LEFT JOIN admins a ON a.id = g.admin_id
    ${used.length ? 'WHERE ' + used.map(([sql], i) => sql.replace('?', `$${i + 1}`)).join(' AND ') : ''}
    ORDER BY g.id DESC LIMIT ${PAGE + 1}`, used.map(([, v]) => v));
  const entries = list.slice(0, PAGE);
  return { entries, next: list.length > PAGE ? entries.at(-1)!.id : null };
});
