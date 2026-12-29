// Speed of the part 3 APIs with 50,000 products and 3 lakh customers (made-up data, test database). Run: npm run test:shop-speed
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { Browser, db, ok } from './client.ts';
import { measure } from './measure.ts';

const q = async (sql: string, v: unknown[] = []) => (await db.query(sql, v)).rows, PRODUCTS = 50_000, CUSTOMERS = 300_000;
async function inside(loginId: number): Promise<Browser> { const b = new Browser(), token = randomUUID(); await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]); b.cookies.set('almighty_session', token); return b; }

let start = performance.now();
await q(`insert into categories (slug, name, parent_id) select 'c' || i, jsonb_build_object('en', 'Category ' || i), case when i > 20 then 1 + i % 20 end from generate_series(1, 200) i`);
await q(`insert into brands (name) select 'Brand ' || i from generate_series(1, 100) i`);
await q(`insert into products (code, slug, category_id, brand_id, name, mrp_paise, dp_paise, gst_bp, hsn_code, stock, low_stock_at, tags, search_text, is_published)
  select 'P' || i, 'p-' || i, 1 + i % 200, 1 + i % 100, jsonb_build_object('en', n, 'hi', 'साबुन ' || i), m, m * 8 / 10, 1800, '21069099', case when i % 10 = 0 then 0 else 100000 end, 5, array['tag' || i % 50], lower(n || ' साबुन ' || i || ' p' || i || ' tag' || i % 50), i % 20 > 0
  from (select i, 5000 + (i * 7919 % 200000) m, (array['Neem','Tulsi','Aloe','Amla','Rose','Turmeric','Honey','Mint'])[1 + i % 8] || ' ' || (array['Soap','Oil','Tea','Cream','Powder','Juice'])[1 + i / 8 % 6] || ' ' || i n from generate_series(1, $1::int) i) x`, [PRODUCTS]);
// 2,000 products with 5 sizes each, spread over the whole list
await q(`insert into product_groups (name, options) select jsonb_build_object('en', 'Group ' || g), '[{"en":"Size"}]' from generate_series(1, 2000) g`);
await q(`update products set group_id = 1 + id % 2000, choices = jsonb_build_array(jsonb_build_object('en', 'S' || id)), choice_key = 's' || id where id % 25 < 5`);
await q(`with l as (insert into logins (kind, login_name, password_hash) select 'customer', (7000000000 + i)::text, 'x' from generate_series(1, $1::int) i returning id, login_name)
  insert into customers (login_id, full_name, mobile) select id, (array['Neha','Amit','Kiran','Ravi','Pooja','Meena','Jay','Asha'])[1 + id % 8] || ' ' || (array['Patel','Shah','Desai','Mehta','Joshi','Rana'])[1 + id / 8 % 6] || ' ' || id, login_name from l`, [CUSTOMERS]);
await q(`insert into cart_items (customer_id, product_id, quantity) select c, 1 + (c * 31 + n * 977) % $1::int, 1 from generate_series(1, 40000) c, generate_series(1, 5) n on conflict do nothing`, [PRODUCTS]);
await q(`insert into addresses (customer_id, house, area, city, state_code, pincode, is_default) select c, 'House ' || c, 'Area', 'City', '24', '380001', true from generate_series(1, 100000) c`);
await q('analyze');
const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('admin', 'speed@example.test', 'x') returning id`);
await q(`insert into admins (login_id, full_name, email, mobile, is_super) values ($1, 'Speed', 'speed@example.test', '9111111111', true)`, [l.id]);
const admin = await inside(l.id), jpg = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#3a7', noise: { type: 'gaussian', mean: 128, sigma: 20 } } }).jpeg().toBuffer();
const cookie = [...admin.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
const upload = async () => { const r = await fetch(`${process.env.API}/api/files?purpose=product`, { method: 'POST', body: new Uint8Array(jpg), headers: { cookie } }); return { status: r.status, data: await r.json() as any }; };
const photo = (await upload()).data.file.id as number;
await q(`insert into product_images (product_id, file_id) select id, $1 from products`, [photo]); await q('analyze product_images');
const crowd = await Promise.all((await q(`select id, login_id from customers where id <= 40000 order by random() limit 200`)).map(c => inside(c.login_id)));
console.log(`${PRODUCTS} products, ${CUSTOMERS} customers made in ${((performance.now() - start) / 1000).toFixed(0)} s`);

const guest = new Browser(), one = () => crowd[Math.floor(Math.random() * crowd.length)]!, n = (max: number) => 1 + Math.floor(Math.random() * max);
const sold = () => { let i; do i = n(PRODUCTS); while (i % 20 === 0 || i % 10 === 0); return i; };
const sizes = () => { let i; do i = n(PRODUCTS); while (i % 20 === 0 || i % 25 >= 5); return i; };
/** A few products that many people want at the same time. */
const popular = () => { let i; do i = 1 + n(40) * 21; while (i % 10 === 0); return i; };
const file = (path: string) => async () => { const r = await fetch(process.env.API + path); await r.arrayBuffer(); return { status: r.status }; };
const work: [string, number, () => Promise<any>][] = [
  ['Home', 300, () => guest.get('/api/store/home')],
  ['Products, newest', 500, () => guest.get('/api/store/products')],
  ['Products, cheap first', 500, () => guest.get('/api/store/products?sort=price_low')],
  ['One category, costly first', 500, () => guest.get(`/api/store/products?sort=price_high&category=${n(200)}`)],
  ['Search a common word', 500, () => guest.get('/api/store/products?search=neem')],
  ['Search a common word, cheap first', 500, () => guest.get('/api/store/products?search=neem%20soap&sort=price_low')],
  ['Search one product', 500, () => guest.get(`/api/store/products?search=p${n(PRODUCTS)}`)],
  ['Search a name nobody has', 500, () => guest.get('/api/store/products?search=zzzzqq')],
  ['Tag and price filter', 500, () => guest.get(`/api/store/products?tag=tag${n(49)}&minPaise=10000&maxPaise=20000`)],
  ['One product', 300, () => guest.get(`/api/store/products/p-${sold()}`)],
  ['One product with sizes', 300, () => guest.get(`/api/store/products/p-${sizes()}`)],
  ['Small photo', 300, file(`/api/files/${photo}?size=small`)],
  ['Cart', 300, () => one().get('/api/cart')],
  ['Put in cart', 500, () => one().put(`/api/cart/items/${popular()}`, { quantity: n(9) })],
  ['Addresses', 300, () => one().get('/api/addresses')],
  ['Save in wishlist', 500, () => one().put(`/api/store/wishlist/${popular()}`, { saved: Math.random() > .5 })],
  ['Admin: products', 500, () => admin.get('/api/admin/products')],
  ['Admin: low stock', 500, () => admin.get('/api/admin/products?stock=low')],
  ['Admin: search products', 500, () => admin.get('/api/admin/products?search=neem')],
  ['Admin: customers', 500, () => admin.get('/api/admin/customers')],
  ['Admin: customer by mobile', 300, () => admin.get(`/api/admin/customers?search=${7000000000 + n(CUSTOMERS)}`)],
  ['Admin: customer by common name', 500, () => admin.get('/api/admin/customers?search=patel')],
  ['Admin: customer by rare name', 500, () => admin.get(`/api/admin/customers?search=${encodeURIComponent('Patel ' + n(CUSTOMERS))}`)],
  ['Admin: change stock', 500, () => admin.post(`/api/admin/products/${sold()}/stock`, { requestId: randomUUID(), quantity: 1, reason: 'purchase' })],
];
// "--only=Search" measures only the lines with that word
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7) ?? '';
for (const people of [1, 50]) for (const [name, limit, w] of work) if (name.includes(only)) await measure(name, limit, people, people === 1 ? .3 : 1, w);
await measure('Admin: send a photo (one after another)', 2000, 1, 1.5, upload);
await db.end();
