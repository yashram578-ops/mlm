type Ask = (sql: string, values?: unknown[]) => Promise<any[]>;
/** Products, customers, invoices and payments for the made-up orders of test:load. Only the first time after it. */
export async function shopData(q: Ask, seller: object): Promise<void> {
  if ((await q('select 1 from products limit 1')).length) return;
  await q(`insert into categories (slug, name) values ('all', '{"en":"All"}')`);
  await q(`insert into products (code, slug, category_id, name, mrp_paise, dp_paise, gst_bp, hsn_code, stock, is_published) select 'P' || i, 'p-' || i, 1, jsonb_build_object('en', 'Item ' || i), case when i = 200 then 899000 else 300000 end, 200000, 1800, '21069099', 100000000, true from generate_series(1, 200) i`);
  await q(`with l as (insert into logins (kind, login_name, password_hash) select 'customer', (7000000000 + i)::text, 'x' from generate_series(1, 100000) i returning id, login_name) insert into customers (login_id, full_name, mobile) select id, 'Neha Patel ' || id, login_name from l`);
  // Every 4th order becomes a customer's order, so both kinds are mixed as in real life.
  await q(`update orders set kind = 'retail', purpose = 'retail', price_type = 'MRP', member_id = null, customer_id = 1 + id % 100000, status = case when id % 1000 = 0 then 'confirmed' else 'processing' end where id % 4 = 0`);
  const parts = [0, 1, 2].map(k => [k, 3]), ship = `'{"name":"Ravi Patel","mobile":"9000000001","house":"1","area":"A","city":"Surat","state":"Gujarat","stateCode":"24","pincode":"395001"}'`;
  await Promise.all(parts.map(p => q(`insert into order_items (order_id, product_id, product_name, quantity, mrp_paise, dp_paise, price_paise, gst_bp, hsn_code) select id, 1 + id % 200, '{"en":"Item"}', 1, 100000, 80000, 100000, 1800, '21069099' from orders where id % $2 = $1`, p)));
  await Promise.all([q(`insert into invoices (order_id, invoice_no, state_code, taxable_paise, cgst_paise, sgst_paise, seller, issued_at) select id, 'A2627-' || lpad(id::text, 8, '0'), '24', 84746, 7627, 7627, $1, created_at from orders order by id`, [JSON.stringify(seller)]),
    q(`insert into payments (order_id, provider_order_id, provider_payment_id, method, amount_paise, status, confirmed_at) select id, 'order_' || id, 'pay_' || id, 'upi', 100000, 'confirmed', paid_at from orders where id % 2 = 0`)]);
  await q(`update orders set ship_to = ${ship} where kind = 'member' and id in (select 1 + (i * 7919) % 1000000 from generate_series(1, 3000) i)`);
  await q(`insert into number_series values ('invoice', '2026-27', 5000000) on conflict do nothing`); await q('vacuum analyze');
}
