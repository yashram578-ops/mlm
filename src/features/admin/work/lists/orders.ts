import { api } from '@/lib/api.ts';
import { dateTime, paiseFrom, rupees } from '@/lib/format.ts';
import type { Detail, WorkAction, WorkList } from '../types.ts';
import { needsWhy, TYPES, why } from './words.ts';

type Kind = 'retail' | 'member';
type Order = { id: number; orderNo: string; status: string; purpose: string | null; priceType: string; totalPaise: number; createdAt: string; payUntil: string | null; name: string; mobile: string; city: string; memberCode: string | null; memberType: string | null };
type FullOrder = { items: { name: string; quantity: number }[]; couriers: { id: number; name: string }[] };
type Next = Partial<Record<'confirmed' | 'processing', number>>;

const line = (o: Order) => ({ id: String(o.id), title: o.orderNo, under: `${o.name}, ${o.city}` });
const buyer = (kind: Kind) => kind === 'member' ? 'member' : 'buyer';
const common = (kind: Kind, o: Order): Detail[] => [
  ['Date', dateTime(o.createdAt)], ['Mobile', o.mobile],
  ...(kind === 'member' ? [['Member ID', o.memberCode], ['Type', TYPES[o.memberType ?? '']], ['Kind', o.purpose === 'joining' ? 'Joining' : 'Repurchase'], ['Price', o.priceType]] as Detail[] : []),
  ['Total', rupees(o.totalPaise)],
];

/** Paid orders that are not on their way yet. First they are packed, then a courier takes them. */
export function ordersToSend(kind: Kind): WorkList<Order, FullOrder, Next> {
  const access = `${kind}_orders:edit` as const, message = `Saved. The ${buyer(kind)} gets a message.`;
  const change = (o: Order, body: object) => api.patch(`admin/orders/${kind}/${o.id}`, { from: o.status, ...body });
  const pack = (o: Order): WorkAction<Order> => ({
    label: 'Start packing', access, run: async () => { await change(o, { status: 'processing' }); return { message, row: { ...o, status: 'processing' } }; },
  });
  const ship = (o: Order, more: FullOrder): WorkAction<Order> => ({
    label: 'Mark as shipped', access,
    form: {
      title: 'Which courier took the parcel?', text: `The ${buyer(kind)} gets a message with the courier and the tracking number.`, back: 'Not yet',
      fields: [{ name: 'courier', label: 'Courier', as: 'choice', options: more.couriers.map(c => ({ value: String(c.id), label: c.name })) }, { name: 'tracking', label: 'Tracking number', placeholder: 'AB123456789' }],
      check: v => v.text('courier') && v.text('tracking') ? undefined : 'Choose the courier and type the tracking number first.',
    },
    run: async v => { await change(o, { status: 'shipped', courierId: Number(v.text('courier')), trackingNo: v.text('tracking') }); return { message }; },
  });
  // A paid member order cannot be cancelled, because income may depend on it.
  const cancel = (o: Order): WorkAction<Order>[] => kind === 'member' ? [] : [{
    label: 'Cancel the order', look: 'link', access,
    form: { title: 'Cancel this order?', text: 'The products go back in stock. The money goes to the list “Money to give back”. The buyer gets a message.', fields: [why], back: 'Keep the order', check: needsWhy },
    run: async v => { await change(o, { status: 'cancelled', reason: v.text('why') }); return { message: 'Cancelled. Now give the money back.', adds: 'refunds' }; },
  }];
  return {
    title: kind === 'member' ? 'Member orders to send' : 'Retail orders to send',
    where: `${kind === 'member' ? 'Member' : 'Retail'} Orders, status Confirmed and Processing`,
    load: async (from) => {
      const statuses = from ? (Object.keys(from) as (keyof Next)[]) : ['confirmed', 'processing'] as const;
      const parts = await Promise.all(statuses.map(async status => ({ status, ...await api.get<{ orders: Order[]; next: number | null }>(`admin/orders/${kind}`, { status, before: from?.[status] }) })));
      const next: Next = Object.fromEntries(parts.filter(p => p.next).map(p => [p.status, p.next]));
      return { rows: parts.flatMap(p => p.orders).sort((a, b) => b.id - a.id), next: Object.keys(next).length ? next : null };
    },
    line: o => ({ ...line(o), mark: o.status === 'processing' ? { text: 'Processing', color: 'purple' } : { text: 'Confirmed', color: 'blue' } }),
    open: async o => (await api.get<{ order: FullOrder }>(`admin/orders/${kind}/${o.id}`)).order,
    details: (o, more) => [...common(kind, o), ['Paid', 'Paid'], ['Products', more.items.map(i => `${i.quantity} x ${i.name}`).join(', ')]],
    actions: (o, more) => [o.status === 'processing' ? ship(o, more) : pack(o), ...cancel(o)],
  };
}

/** Orders by bank transfer. Staff look in the bank first, and then confirm with their own password. */
export function bankPayments(kind: Kind): WorkList<Order> {
  return {
    title: kind === 'member' ? 'Member bank payments to confirm' : 'Retail bank payments to confirm',
    where: `${kind === 'member' ? 'Member' : 'Retail'} Orders, payment Waiting for bank transfer`,
    load: async before => { const a = await api.get<{ orders: Order[]; next: number | null }>(`admin/orders/${kind}`, { payment: 'bank', before }); return { rows: a.orders, next: a.next }; },
    line,
    details: o => [...common(kind, o), ['Paid', 'Waiting for bank transfer'], ...(o.payUntil ? [['Pay before', dateTime(o.payUntil)]] as Detail[] : [])],
    actions: o => [{
      label: 'Confirm a bank payment', access: `${kind}_orders:confirm_payment`,
      form: {
        title: `Did you see ${rupees(o.totalPaise)} in the company’s bank account?`, text: 'Look in the bank first. Never confirm from a photo or a message.', confirm: 'Yes, the money is there', back: 'Not now',
        fields: [{ name: 'amount', label: 'Amount in the bank', as: 'number', placeholder: rupees(o.totalPaise) }, { name: 'reference', label: 'Reference number from the bank' }, { name: 'password', label: 'Your password', as: 'password' }],
        check: v => paiseFrom(v.text('amount')) !== o.totalPaise ? 'The amount is not the total of this order. Please check the bank again.' : !v.text('reference') ? 'Type the reference number from the bank.' : !v.text('password') ? 'Type your password to continue.' : undefined,
      },
      run: async v => {
        const { result } = await api.post<{ result: 'confirmed' | 'refund_due' }>(`admin/orders/${kind}/${o.id}/payment`, { amountPaise: o.totalPaise, reference: v.text('reference'), password: v.text('password') });
        return result === 'confirmed' ? { message: `The order is confirmed. The ${buyer(kind)} gets a message.`, adds: kind === 'member' ? 'memberOrders' : 'retailOrders' }
          : { message: 'The money is saved, but this order cannot be used any more. It is now in “Money to give back”.', bad: true, adds: 'refunds' };
      },
    }],
  };
}
