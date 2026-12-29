import { pool } from '@/server/db.ts';
import { invoicePage } from '@/server/invoices.ts';
import { orderToPay } from '@/server/orders.ts';
import { route, sendPage } from '@/server/route.ts';
import { can } from '@/server/session.ts';

/** A page that is ready to print or to save as a PDF. For the buyer, and for staff who may see invoices. */
export const GET = route({ who: 'loggedIn' }, async ({ actor, id }) => {
  if (!can(actor, 'invoices:view')) await orderToPay(actor, id);
  return sendPage(await invoicePage(pool, id));
});
