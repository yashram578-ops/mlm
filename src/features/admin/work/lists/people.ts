import { api } from '@/lib/api.ts';
import { dateTime, dayMonthYear, firstName } from '@/lib/format.ts';
import type { Detail, WorkList } from '../types.ts';
import { LANGUAGES } from './words.ts';

type Ticket = { id: number; ticketNo: string; subject: string; topic: string; updatedAt: string; name: string; memberCode: string };
type FullTicket = { mobile: string; language: string; messages: { message: string; from: 'member' | 'support' }[] };
export const tickets: WorkList<Ticket, FullTicket> = {
  title: 'Open tickets', where: 'Support, tab Open',
  load: async from => { const a = await api.get<{ tickets: Ticket[]; next: number | null }>('admin/tickets', { status: 'open', from }); return { rows: a.tickets, next: a.next }; },
  line: t => ({ id: String(t.id), title: t.subject, under: `${t.ticketNo}, ${t.name}` }),
  open: async t => (await api.get<{ ticket: FullTicket }>(`admin/tickets/${t.id}`)).ticket,
  details: (t, more) => [['Topic', t.topic], ['Waiting since', dateTime(t.updatedAt)], ['Words', more.messages.filter(m => m.from === 'member').at(-1)?.message],
    ...(more.language !== 'en' ? [['Language', `${LANGUAGES[more.language] ?? more.language}. Please answer in this language`]] as Detail[] : []), ['Member ID', t.memberCode], ['Mobile', more.mobile]],
  actions: t => [{
    label: 'Answer', access: 'support:edit',
    form: { title: 'Write an answer', text: 'Short and friendly. First the answer, then the reason. Never ask for a password or for full bank numbers.', confirm: 'Send', back: 'Not now', fields: [{ name: 'answer', label: 'Your answer', as: 'long' }], check: v => v.text('answer').length < 2 ? 'Write an answer.' : undefined },
    run: async (v, requestId) => { await api.post(`admin/tickets/${t.id}/replies`, { requestId, message: v.text('answer') }); return { message: `Sent. ${firstName(t.name)} gets a message.` }; },
  }],
};

type Member = { id: number; code: string; name: string; mobile: string };
type FullMember = { nanoAchievedAt: string | null; nanoFeeTakenAt: string | null };
export const nanoCards: WorkList<Member, FullMember> = {
  title: 'Nano cards to send', where: 'MLM Members, filter Nano card to send',
  load: async before => { const a = await api.get<{ members: Member[]; next: number | null }>('admin/members', { nanoCard: 'waiting', before }); return { rows: a.members, next: a.next }; },
  line: m => ({ id: String(m.id), title: m.name, under: m.code }),
  open: async m => (await api.get<{ member: FullMember }>(`admin/members/${m.id}`)).member,
  details: (m, more) => [['Reached the nano card', more.nanoAchievedAt && dayMonthYear(more.nanoAchievedAt)], ['Amount taken from a payout', more.nanoFeeTakenAt && dayMonthYear(more.nanoFeeTakenAt)], ['Mobile', m.mobile], ['Card sent', 'Not yet']],
  actions: m => [{ label: 'The card was sent', access: 'members:edit', run: async () => { await api.patch(`admin/members/${m.id}/status`, { nanoCardSent: true }); return { message: 'Saved.' }; } }],
};
