import { z } from 'zod';
import { say, type Words } from './catalogue.ts';
import { one, pool, rows, transaction, type Db } from './db.ts';
import { brokenRule, notFound } from './errors.ts';
import { slowDown } from './limits.ts';
import { memberId, requestId } from './members.ts';
import type { Audit } from './route.ts';
import { asMemberCode, PAGE } from './team.ts';

const message = z.string().trim().min(2, 'Write your message.').max(3_000);
/** A new question, or a reply to an old one. */
export const memberTicketBody = z.union([z.strictObject({ requestId, topicId: z.int().positive(), subject: z.string().trim().min(3, 'Write in a few words what it is about.').max(150), message }), z.strictObject({ requestId, ticketId: z.int().positive(), message })]);
export const ticketsQuery = z.object({ before: memberId.optional() });

export async function myTickets(id: number, before: number | undefined, language: string) {
  const [list, topics] = await Promise.all([rows<{ id: number; topic: Words }>(pool, `SELECT t.id, t.ticket_no AS "ticketNo", t.subject, t.status, s.name AS topic, t.created_at AS "createdAt", t.updated_at AS "updatedAt" FROM tickets t JOIN ticket_sections s ON s.id = t.section_id
      WHERE t.member_id = $1 AND ($2::bigint IS NULL OR t.id < $2) ORDER BY t.id DESC LIMIT ${PAGE + 1}`, [id, before ?? null]), rows<{ id: number; name: Words }>(pool, 'SELECT id, name FROM ticket_sections WHERE is_active ORDER BY sort_order, id')]);
  return { tickets: list.slice(0, PAGE).map(t => ({ ...t, topic: say(t.topic, language) })), next: list.length > PAGE ? list[PAGE - 1]!.id : null, topics: topics.map(t => ({ id: t.id, name: say(t.name, language) })) };
}
/** The last 200 messages. Members see "support", never the name of an admin. */
const messagesOf = (id: number, forStaff: boolean) => rows(pool, `SELECT * FROM (SELECT x.id, x.message, x.created_at AS "createdAt", CASE WHEN x.admin_id IS NULL THEN 'member' ELSE 'support' END AS "from" ${forStaff ? ', a.full_name AS "adminName"' : ''}
  FROM ticket_messages x ${forStaff ? 'LEFT JOIN admins a ON a.id = x.admin_id' : ''} WHERE x.ticket_id = $1 ORDER BY x.id DESC LIMIT 200) y ORDER BY id`, [id]);
export async function myTicket(member: number, id: number, language: string) {
  const t = await one<{ topic: Words }>(pool, `SELECT t.id, t.ticket_no AS "ticketNo", t.subject, t.status, s.name AS topic, t.created_at AS "createdAt" FROM tickets t JOIN ticket_sections s ON s.id = t.section_id WHERE t.id = $1 AND t.member_id = $2`, [id, member]);
  if (!t) throw notFound('This ticket');
  return { ...t, topic: say(t.topic, language), messages: await messagesOf(id, false) };
}

export async function writeTicket(member: number, b: z.output<typeof memberTicketBody>): Promise<number> {
  const before = await one<{ id: number }>(pool, `SELECT t.id FROM tickets t WHERE t.member_id = $1 AND (t.request_id = $2 OR t.id = (SELECT ticket_id FROM ticket_messages WHERE request_id = $2))`, [member, b.requestId]);
  if (before) return before.id;                                                  // a double tap
  await slowDown('ticket', member);
  try {
    return await transaction(async db => {
      if ('ticketId' in b) {
        const t = await one<{ id: number }>(db, 'SELECT id FROM tickets WHERE id = $1 AND member_id = $2 FOR UPDATE', [b.ticketId, member]);
        if (!t) throw notFound('This ticket');
        await db.query('INSERT INTO ticket_messages (ticket_id, message, request_id) VALUES ($1, $2, $3)', [t.id, b.message, b.requestId]);
        await db.query(`UPDATE tickets SET status = 'open', updated_at = now() WHERE id = $1`, [t.id]);        // staff see it again, also when it was closed
        return t.id;
      }
      if (!await one(db, 'SELECT 1 FROM ticket_sections WHERE id = $1 AND is_active', [b.topicId])) throw notFound('This topic');
      const t = (await one<{ id: number }>(db, 'INSERT INTO tickets (member_id, section_id, subject, request_id) VALUES ($1, $2, $3, $4) RETURNING id', [member, b.topicId, b.subject, b.requestId]))!;
      await db.query('INSERT INTO ticket_messages (ticket_id, message) VALUES ($1, $2)', [t.id, b.message]);
      return t.id;
    });
  } catch (e) {
    if (['tickets_request_id_key', 'ticket_messages_request_id_key'].includes(brokenRule(e) ?? '')) { const t = await one<{ id: number }>(pool, `SELECT t.id FROM tickets t WHERE t.member_id = $1 AND (t.request_id = $2 OR t.id = (SELECT ticket_id FROM ticket_messages WHERE request_id = $2))`, [member, b.requestId]); if (t) return t.id; }
    throw e;
  }
}

// ----- For staff -----

const STATUS = z.enum(['open', 'under_process', 'closed']);
export const staffTicketsQuery = z.object({ status: STATUS.optional(), topicId: memberId.optional(), search: z.string().trim().regex(/^$|^(alm)?\d{7}$|^T\d{6,}$/i, 'Type a ticket number or a member ID.').default(''), from: memberId.optional() });
/** Questions that still wait: the oldest first. Everything else: the newest first. */
export async function listTickets(q: z.output<typeof staffTicketsQuery>) {
  const status = q.status ?? (q.search ? null : 'open'), oldest = status === 'open' || status === 'under_process', code = asMemberCode(q.search);
  const list = await rows<{ id: number }>(pool, `SELECT t.id, t.ticket_no AS "ticketNo", t.subject, t.status, s.name->>'en' AS topic, t.created_at AS "createdAt", t.updated_at AS "updatedAt", m.member_code AS "memberCode", m.full_name AS name
    FROM tickets t JOIN ticket_sections s ON s.id = t.section_id JOIN members m ON m.id = t.member_id
    WHERE ($1::text IS NULL OR t.status = $1) AND ($2::bigint IS NULL OR t.section_id = $2) AND ($3::bigint IS NULL OR t.id ${oldest ? '>' : '<'} $3) ${q.search ? code ? 'AND t.member_id = (SELECT id FROM members WHERE member_code = $4)' : 'AND t.ticket_no = $4' : ''}
    ORDER BY t.id ${oldest ? 'ASC' : 'DESC'} LIMIT ${PAGE + 1}`, [status, q.topicId ?? null, q.from ?? null, ...(q.search ? [code ?? q.search.toUpperCase()] : [])]);
  return { tickets: list.slice(0, PAGE), next: list.length > PAGE ? list[PAGE - 1]!.id : null };
}
export async function openTicket(id: number) {
  const t = await one(pool, `SELECT t.id, t.ticket_no AS "ticketNo", t.subject, t.status, s.name->>'en' AS topic, t.created_at AS "createdAt", t.updated_at AS "updatedAt", m.id AS "memberId", m.member_code AS "memberCode", m.full_name AS name, m.mobile, m.type, m.language
    FROM tickets t JOIN ticket_sections s ON s.id = t.section_id JOIN members m ON m.id = t.member_id WHERE t.id = $1`, [id]);
  if (!t) throw notFound('This ticket');
  return { ...t, messages: await messagesOf(id, true) };
}
export const answerBody = z.strictObject({ requestId, message: message.optional(), status: STATUS.optional() }).refine(b => b.message || b.status, 'Write an answer or choose a status.');
/** A reply, a new status, or both. After a reply the ticket is under process, if no other status is chosen. */
export async function answerTicket(id: number, b: z.output<typeof answerBody>, adminId: number, audit: (db: Db, e: Audit) => Promise<void>): Promise<void> {
  await transaction(async db => {
    const t = await one<{ status: string; memberId: number; ticketNo: string }>(db, 'SELECT status, member_id AS "memberId", ticket_no AS "ticketNo" FROM tickets WHERE id = $1 FOR UPDATE', [id]);
    if (!t) throw notFound('This ticket');
    if (await one(db, 'SELECT 1 FROM ticket_messages WHERE request_id = $1', [b.requestId])) return;           // a double tap
    const status = b.status ?? 'under_process';
    if (b.message) {
      await db.query('INSERT INTO ticket_messages (ticket_id, admin_id, message, request_id) VALUES ($1, $2, $3, $4)', [id, adminId, b.message, b.requestId]);
      await db.query(`INSERT INTO jobs (kind, payload) VALUES ('member_message', $1)`, [JSON.stringify({ message: 'ticket_answered', memberId: t.memberId, data: { ticket: t.ticketNo, ticketId: id } })]);
    } else if (status === t.status) return;
    await db.query('UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
    await audit(db, { action: b.message ? 'ticket_answered' : 'ticket_status', entity: 'ticket', entityId: id, old: { status: t.status }, new: { status } });
  });
}
