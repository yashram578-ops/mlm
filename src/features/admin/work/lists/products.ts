import { api } from '@/lib/api.ts';
import { dateTime, number, rupees } from '@/lib/format.ts';
import type { WorkList } from '../types.ts';

type Review = { id: number; rating: number; comment: string | null; createdAt: string; product: string; orderNo: string; name: string };
export const reviews: WorkList<Review> = {
  title: 'Reviews to read', where: 'Reviews, tab To read',
  load: async before => { const a = await api.get<{ items: Review[]; next: number | null }>('admin/content/reviews', { status: 'waiting', before }); return { rows: a.items, next: a.next }; },
  line: r => ({ id: String(r.id), title: r.comment || '(no words)', under: `${r.rating} of 5, ${r.name}` }),
  details: r => [['Product', r.product], ['Order', r.orderNo], ['Date', dateTime(r.createdAt)]],
  actions: r => [
    { label: 'Show in the shop', access: 'cms:approve', run: async () => { await api.patch(`admin/content/reviews/${r.id}`, { isApproved: true }); return { message: 'Shown in the shop.' }; } },
    { label: 'Delete', look: 'plain', access: 'cms:delete', form: { title: 'Delete this review?', text: 'It is gone for good. The buyer can write a new one.', confirm: 'Delete', back: 'Keep it' }, run: async () => { await api.remove(`admin/content/reviews/${r.id}`); return { message: 'Deleted.' }; } },
  ],
};

type Product = { id: number; code: string; fullName: { en: string }; available: number; lowStockAt: number; mrpPaise: number | null; dpPaise: number | null };
export const lowStock: WorkList<Product> = {
  title: 'Products with low stock', where: 'Products, filter Low stock',
  load: async before => { const a = await api.get<{ products: Product[]; next: number | null }>('admin/products', { stock: 'low', published: 'true', before }); return { rows: a.products, next: a.next }; },
  line: p => ({ id: String(p.id), title: p.fullName.en, under: p.code }),
  details: p => [['Free stock', `${number(p.available)} · Low`], ['MRP', p.mrpPaise === null ? 'Not set' : rupees(p.mrpPaise)], ['DP', p.dpPaise === null ? 'Not set' : rupees(p.dpPaise)]],
  actions: p => [{
    label: 'Add stock', access: 'products:edit',
    form: { title: 'Add stock', back: 'Not now', fields: [{ name: 'many', label: 'How many came?', as: 'number', placeholder: '50' }, { name: 'note', label: 'Note', placeholder: 'Bill 118 of the maker' }], check: v => /^[1-9]\d{0,5}$/.test(v.text('many')) ? undefined : 'How many came? Type more than 0.' },
    run: async (v, requestId) => {
      const { available } = await api.post<{ available: number }>(`admin/products/${p.id}/stock`, { requestId, quantity: Number(v.text('many')), reason: 'purchase', ...(v.text('note') && { note: v.text('note') }) });
      return { message: available > p.lowStockAt ? 'Saved. The shop shows it within a minute.' : `Saved. ${number(available)} are free now, and that is still low.`, ...(available <= p.lowStockAt && { row: { ...p, available } }) };
    },
  }],
};
