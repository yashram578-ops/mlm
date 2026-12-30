import { api } from '@/lib/api.ts';
import { dateTime, dayMonth, firstName, rupees } from '@/lib/format.ts';
import type { WorkList } from '../types.ts';
import { needsWhy, why } from './words.ts';

type Return = { id: number; orderNo: string; name: string; mobile: string; reason: string; refundPaise: number; recordedBy: string; createdAt: string; items: { itemId: number; name: string; quantity: number }[] };
export const returns: WorkList<Return> = {
  title: 'Returns to decide', where: 'Returns and Refunds, tab Returns',
  load: async before => { const a = await api.get<{ returns: Return[]; next: number | null }>('admin/returns', { status: 'recorded', before }); return { rows: a.returns, next: a.next }; },
  line: r => ({ id: String(r.id), title: r.orderNo, under: r.name }),
  details: r => [['What comes back', r.items.map(i => `${i.quantity} x ${i.name}`).join(', ')], ['Why', r.reason], ['Amount', rupees(r.refundPaise)], ['Mobile', r.mobile], ['Recorded by', r.recordedBy], ['Date', dateTime(r.createdAt)]],
  actions: r => [
    {
      label: 'Approve the return', access: 'returns:approve',
      form: {
        title: 'Approve this return?', confirm: 'Yes, approve', back: 'Look again', text: `${rupees(r.refundPaise)} goes to the list “Money to give back”. Tick only products that are good enough to sell again. ${firstName(r.name)} gets a message.`,
        fields: r.items.map(i => ({ name: `item${i.itemId}`, as: 'tick', label: `Back in stock: ${i.quantity} x ${i.name}` })),
      },
      run: async v => { await api.patch(`admin/returns/${r.id}`, { decision: 'approve', backToStock: r.items.map(i => i.itemId).filter(i => v.ticked(`item${i}`)) }); return { message: `Approved. ${rupees(r.refundPaise)} is now in Money to give back.`, adds: 'refunds' }; },
    },
    {
      label: 'Reject', look: 'plain', access: 'returns:approve', form: { title: 'Reject this return?', text: `No money is given back. ${firstName(r.name)} gets a message with your reason, so write it politely.`, fields: [why], confirm: 'Reject the return', back: 'Look again', check: needsWhy },
      run: async v => { await api.patch(`admin/returns/${r.id}`, { decision: 'reject', reason: v.text('why') }); return { message: `Rejected. ${firstName(r.name)} gets a message.` }; },
    },
  ],
};

type Refund = { kind: 'return' | 'payment'; id: number; orderNo: string; name: string; mobile: string; amountPaise: number; since: string; why: string; paymentId: string | null };
/** These pages never send money. Staff give it back first, and then save the number of the refund here. */
export const refunds: WorkList<Refund> = {
  title: 'Money to give back', where: 'Returns and Refunds, tab Money to give back',
  load: async () => ({ rows: (await api.get<{ refunds: Refund[] }>('admin/returns', { list: 'refund_due' })).refunds }),
  line: r => ({ id: `${r.kind}${r.id}`, title: rupees(r.amountPaise), under: `${r.name}, ${r.orderNo}` }),
  details: r => [['Waits since', dayMonth(r.since)], ['Why', r.why], ['Mobile', r.mobile], ['Payment number', r.paymentId ?? 'Not known']],
  actions: r => [{
    label: 'Save the refund', access: 'returns:approve',
    form: {
      title: `Give ${rupees(r.amountPaise)} back to ${r.name}`, text: 'This page sends no money. First give the money back, in Razorpay or from the bank. Then type the refund number here.', back: 'Not now',
      fields: [{ name: 'number', label: 'Refund number', placeholder: 'rfnd_XXXXXXXXXXXX' }], check: v => v.text('number') ? undefined : 'Type the refund number from Razorpay or from the bank.',
    },
    run: async v => { await api.post(`admin/refunds/${r.kind}/${r.id}`, { reference: v.text('number') }); return { message: 'Saved. This refund is finished.' }; },
  }],
};
