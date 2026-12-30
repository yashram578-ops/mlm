import { api } from '@/lib/api.ts';
import { clock, dayMonth, number, periodName, rupees } from '@/lib/format.ts';
import type { PayoutRun, RunSummary } from '../../dashboard/types.ts';
import type { Detail, WorkAction, WorkList } from '../types.ts';
import { needsWhy, why } from './words.ts';

type Run = PayoutRun & { summary: RunSummary; checkedAt: string | null; checkedBy: string | null };
type FullRun = { last: { summary: RunSummary } | null };
const members = (n: number) => `${number(n)} ${n === 1 ? 'member' : 'members'}`;
const amount = (n: number, paise: number) => n ? `${rupees(paise)}, ${members(n)}` : rupees(paise);

const details = (r: Run, more: FullRun): Detail[] => [
  ['To pay now', rupees(r.summary.toPayPaise)], [r.kind === 'week' ? 'Last week' : 'Last month', more.last ? rupees(more.last.summary.toPayPaise) : 'This is the first list'],
  ['Waits for KYC', amount(r.summary.waitForKyc, r.summary.waitForKycPaise)], ['Waits, because blocked', amount(r.summary.blocked, r.summary.blockedPaise)],
  // The marked members: staff look at them before they say that the list is right.
  ...(r.summary.overLimit ? [['Over the weekly limit', members(r.summary.overLimit)]] as Detail[] : []), ...(r.summary.samePan ? [['More accounts on one PAN', members(r.summary.samePan)]] as Detail[] : []),
  ...(r.checkedBy && r.checkedAt ? [['Checked by', `${r.checkedBy}, ${dayMonth(r.checkedAt)}`]] as Detail[] : []),
];
const reject = (r: Run, access: 'payouts:approve'): WorkAction<Run> => ({
  label: 'Reject the list', look: 'plain', access, form: { title: 'Reject this list?', text: 'Nothing is paid. The system makes a new list by itself in a few minutes. This is possible until the list is approved.', fields: [why], back: 'Keep the list', check: needsWhy },
  run: async v => { await api.post(`admin/payouts/${r.id}/approve`, { decision: 'reject', reason: v.text('why') }); return { message: 'Rejected. A new list comes in a few minutes.' }; },
});
const list = (status: 'prepared' | 'checked'): Pick<WorkList<Run, FullRun>, 'load' | 'line' | 'open' | 'details'> => ({
  load: async before => { const a = await api.get<{ runs: Run[]; next: number | null }>('admin/payouts', { status, before }); return { rows: a.runs, next: a.next }; },
  line: r => ({ id: String(r.id), title: periodName(r), under: members(r.summary.toPay) }),
  open: async r => (await api.get<{ run: FullRun }>(`admin/payouts/${r.id}`)).run, details,
});

export const payoutsToCheck: WorkList<Run, FullRun> = {
  title: 'Payout lists to check', where: 'Payouts, status Prepared', ...list('prepared'),
  actions: r => [{
    label: 'I checked this list', access: 'payouts:check',
    form: {
      title: 'Did you check the list?', text: 'After this, a different admin must approve it. You cannot approve it yourself.', confirm: 'Yes, I checked it', back: 'Look again',
      fields: [{ name: 'totals', as: 'tick', label: 'I looked at the totals and compared them with the list before.' }, { name: 'marked', as: 'tick', label: 'I looked at the marked members.' }],
      check: v => v.ticked('totals') && v.ticked('marked') ? undefined : 'Tick both lines first.',
    },
    run: async () => { await api.post(`admin/payouts/${r.id}/check`); return { message: 'Saved. Now a different admin must approve it.', adds: 'payoutsToApprove' }; },
  }, reject(r, 'payouts:approve')],
};
export const payoutsToApprove: WorkList<Run, FullRun> = {
  title: 'Payout lists to approve', where: 'Payouts, status Checked', ...list('checked'),
  actions: r => [{
    label: 'Approve the payout', access: 'payouts:approve',
    form: {
      title: `Approve: ${periodName(r)}`, back: 'Look again', fields: [{ name: 'password', as: 'password', label: 'Your password' }],
      text: `${r.checkedBy && r.checkedAt ? `Checked by ${r.checkedBy} on ${dayMonth(r.checkedAt)}, ${clock(r.checkedAt)}. ` : ''}You approve ${rupees(r.summary.toPayPaise)} for ${members(r.summary.toPay)}. After this, the amounts cannot be changed.`,
      check: v => v.text('password') ? undefined : 'Type your password to continue.',
    },
    run: async v => { await api.post(`admin/payouts/${r.id}/approve`, { decision: 'approve', password: v.text('password') }); return { message: 'Approved. The bank file can be made in a minute.' }; },
  }, reject(r, 'payouts:approve')],
};
