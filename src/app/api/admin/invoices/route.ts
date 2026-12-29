import { invoicesQuery, listInvoices } from '@/server/orders.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'invoices:view', query: invoicesQuery }, async ({ query }) => listInvoices(query));
