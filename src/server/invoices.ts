import { one, rows, type Db } from './db.ts';
import { notFound } from './errors.ts';
import type { Order } from './payments.ts';
import { amountCell as money, printPage, rupees, safe } from './print.ts';
import { savedSettings, type Seller } from './shop-settings.ts';

export type Line = { name: string; hsnCode: string; quantity: number; pricePaise: number; gstBp: number };
type Taxed = Line & { totalPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number };

/** Prices already include GST, so the tax is taken out of the price. Every line adds up to the exact paise. */
export function taxLine(l: Line, sameState: boolean): Taxed {
  const totalPaise = l.pricePaise * l.quantity, taxable = totalPaise * 10_000 / (10_000 + l.gstBp);
  if (!sameState) { const igstPaise = Math.round(totalPaise - taxable); return { ...l, totalPaise, taxablePaise: totalPaise - igstPaise, cgstPaise: 0, sgstPaise: 0, igstPaise }; }
  const half = Math.round((totalPaise - taxable) / 2);                          // both halves are always equal
  return { ...l, totalPaise, taxablePaise: totalPaise - 2 * half, cgstPaise: half, sgstPaise: half, igstPaise: 0 };
}

const taxedLines = async (db: Db, orderId: number, deliveryPaise: number, sameState: boolean): Promise<Taxed[]> => taxLines(await rows<Line>(db, `SELECT product_name->>'en' AS name, hsn_code AS "hsnCode", quantity, price_paise AS "pricePaise", gst_bp AS "gstBp" FROM order_items WHERE order_id = $1 ORDER BY id`, [orderId]), deliveryPaise, sameState);
/** The lines of one invoice. */
export function taxLines(items: Line[], deliveryPaise: number, sameState: boolean): Taxed[] {
  const lines = [...items];
  if (deliveryPaise > 0 && lines.length) {                                                       // delivery follows the goods: the highest rate in the order (the accountant must confirm)
    const top = lines.reduce((a, b) => b.gstBp > a.gstBp ? b : a);
    lines.push({ name: 'Delivery', hsnCode: top.hsnCode, quantity: 1, pricePaise: deliveryPaise, gstBp: top.gstBp });
  }
  return lines.map(l => taxLine(l, sameState));
}
const total = (l: Taxed[], k: 'taxablePaise' | 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'totalPaise') => l.reduce((t, x) => t + x[k], 0);

/** Saved together with the payment. Numbers follow each other without a gap, as GST needs. For example A2627-00000001. */
export async function makeInvoice(db: Db, o: Pick<Order, 'id' | 'deliveryPaise' | 'shipTo'>): Promise<void> {
  const { seller } = await savedSettings(db);
  if (!seller) throw new Error('the company details for invoices are missing');
  const lines = await taxedLines(db, o.id, o.deliveryPaise, seller.stateCode === o.shipTo.stateCode);
  const { y, m } = (await one<{ y: number; m: number }>(db, `SELECT extract(year FROM d)::int AS y, extract(month FROM d)::int AS m FROM (SELECT now() AT TIME ZONE 'Asia/Kolkata' AS d) x`))!, from = m >= 4 ? y : y - 1;
  const year = `${from}-${String((from + 1) % 100).padStart(2, '0')}`;
  const { no } = (await one<{ no: number }>(db, `INSERT INTO number_series (kind, financial_year, last_no) VALUES ('invoice', $1, 1) ON CONFLICT (kind, financial_year) DO UPDATE SET last_no = number_series.last_no + 1 RETURNING last_no AS no`, [year]))!;
  await db.query(`INSERT INTO invoices (order_id, invoice_no, state_code, taxable_paise, cgst_paise, sgst_paise, igst_paise, seller) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [o.id, `A${year.slice(2, 4)}${year.slice(5)}-${String(no).padStart(8, '0')}`, o.shipTo.stateCode, total(lines, 'taxablePaise'), total(lines, 'cgstPaise'), total(lines, 'sgstPaise'), total(lines, 'igstPaise'), JSON.stringify(seller)]);
}

// ----- The page to print -----

type Saved = { invoiceNo: string; issuedAt: Date; seller: Seller; orderNo: string; status: string; deliveryPaise: number; code: string | null; shipTo: { name: string; mobile: string; house: string; area: string; city: string; state: string; stateCode: string; pincode: string } };

export async function invoicePage(db: Db, orderId: number): Promise<string> {
  const v = await one<Saved>(db, `SELECT v.invoice_no AS "invoiceNo", v.issued_at AS "issuedAt", v.seller, o.order_no AS "orderNo", o.status, o.delivery_paise AS "deliveryPaise", o.ship_to AS "shipTo", m.member_code AS code
    FROM invoices v JOIN orders o ON o.id = v.order_id LEFT JOIN members m ON m.id = o.member_id WHERE v.order_id = $1`, [orderId]);
  if (!v) throw notFound('This invoice');
  const same = v.seller.stateCode === v.shipTo.stateCode, lines = await taxedLines(db, orderId, v.deliveryPaise, same), s = v.shipTo;
  const taxes = (l: { cgstPaise: number; sgstPaise: number; igstPaise: number }) => same ? money(l.cgstPaise) + money(l.sgstPaise) : money(l.igstPaise);
  const sums = { cgstPaise: total(lines, 'cgstPaise'), sgstPaise: total(lines, 'sgstPaise'), igstPaise: total(lines, 'igstPaise') };
  return printPage(`Invoice ${v.invoiceNo}`, `<h1>Tax invoice${v.status === 'cancelled' ? ' (order cancelled)' : ''}</h1>
<div class="two"><div><b>${safe(v.seller.name)}</b><br>${safe(v.seller.address)}<br>GSTIN: ${safe(v.seller.gstin)}</div>
<div>Invoice number: <b>${safe(v.invoiceNo)}</b><br>Date: ${safe(v.issuedAt.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }))}<br>Order: ${safe(v.orderNo)}</div>
<div>Bill to and deliver to:<br><b>${safe(s.name)}</b>${v.code ? ` (${safe(v.code)})` : ''}<br>${safe(s.house)}, ${safe(s.area)}<br>${safe(s.city)}, ${safe(s.state)} ${safe(s.pincode)}<br>Mobile: ${safe(s.mobile)}<br>Place of supply: ${safe(s.state)} (${safe(s.stateCode)})</div></div>
<div class="wide"><table><thead><tr><th>Product</th><th>HSN</th><th class="n">Quantity</th><th class="n">Price</th><th class="n">Before tax</th><th class="n">GST %</th>${same ? '<th class="n">CGST</th><th class="n">SGST/UTGST</th>' : '<th class="n">IGST</th>'}<th class="n">Total</th></tr></thead><tbody>
${lines.map(l => `<tr><td>${safe(l.name)}</td><td>${safe(l.hsnCode)}</td><td class="n">${l.quantity}</td>${money(l.pricePaise)}${money(l.taxablePaise)}<td class="n">${l.gstBp / 100}</td>${taxes(l)}${money(l.totalPaise)}</tr>`).join('\n')}
</tbody><tfoot><tr><th colspan="4">Total in rupees</th>${money(total(lines, 'taxablePaise'))}<td></td>${taxes(sums)}<td class="n"><b>${rupees(total(lines, 'totalPaise'))}</b></td></tr></tfoot></table></div>
<p>Prices include GST. This invoice was made by a computer and needs no signature.</p>`);
}
