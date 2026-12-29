import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { Browser, db, ok, refused } from './client.ts';

const PW = 'Green-Mango-42', owner = new Browser(), OWNER = 'owner@example.test', API = process.env.API!;
let n = 0, mobile = 9500000000;
const q = async (sql: string, values: unknown[] = []) => (await db.query(sql, values)).rows;
const nextMobile = () => String(++mobile);

/** Logs in straight in the test database. */
async function inside(loginId: number): Promise<Browser> {
  const b = new Browser(), token = randomUUID();
  await q(`insert into sessions (login_id, token_hash, expires_at) values ($1, sha256($2::text::bytea), now() + interval '1 day')`, [loginId, token]);
  b.cookies.set('almighty_session', token); return b;
}
async function admin(access: string[]) {
  const made = ok(await owner.post('/api/admin/admins', { fullName: 'Shop Staff', email: `shop${++n}@example.test`, mobile: nextMobile(), access, password: PW }));
  await q('update logins set must_change_password = false where id = $1', [made.admin.loginId]);
  return { b: await inside(made.admin.loginId), id: made.admin.id as number };
}
/** Joining is tested in part 2, so here a member is saved directly. */
async function member(type: 'red' | 'orange' | 'green', language = 'en') {
  const [l] = await q(`insert into logins (kind, login_name, password_hash) values ('member', 'alm' || $1::int, 'x') returning id`, [1000000 + ++n]);
  const [top] = await q('select id, place_id from members where place_id = (select id from tree_places where parent_id is null)');
  const [spot] = top ? await q(`select l.parent, l.on_side from nearest_empty_place($1, 'L') l where l.parent is not null union all select r.parent, r.on_side from nearest_empty_place($1, 'R') r where r.parent is not null limit 1`, [top.place_id]) : [{ parent: null, on_side: null }];
  const kind = top ? type : 'green', [p] = await q('insert into tree_places (parent_id, side) values ($1, $2) on conflict (parent_id, side) do update set side = excluded.side returning id', [spot.parent, spot.on_side]);
  const [m] = await q(`insert into members (member_code, login_id, sponsor_id, place_id, full_name, date_of_birth, mobile, pan_hash, pan_encrypted, pan_last4, language, red_expires_on, type, status, orange_at, upgrade_deadline, green_at)
    values ('ALM' || $1::int, $2, $3, $4, 'Shop Member', '1990-01-01', $5, sha256($5::text::bytea), '\\x00', '1234', $6, current_date + 9, $7::text, case when $7::text = 'red' then 'pending' else 'active' end,
      case when $7::text = 'orange' then now() end, case when $7::text = 'orange' then current_date + 9 end, case when $7::text = 'green' then now() end) returning id`, [1000000 + n, l.id, top?.id ?? null, p.id, nextMobile(), language, kind]);
  return { b: await inside(l.id), id: m.id as number, loginId: l.id as number };
}
async function customer(extra = {}) {
  const b = new Browser(), phone = nextMobile(); ok(await b.post('/api/store/register', { fullName: 'Neha Desai', mobile: phone, password: PW, ...extra }));
  return { b, phone, id: (await q('select id from customers where mobile = $1', [phone]))[0].id as number };
}
/** Sends the file itself, the way the page does. */
async function upload(b: Browser, purpose: string, data: Buffer | string) {
  const res = await fetch(`${API}/api/files?purpose=${purpose}`, { method: 'POST', body: typeof data === 'string' ? data : new Uint8Array(data), headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/octet-stream' } });
  const body = await res.json() as any; return { status: res.status, data: body, code: body?.error?.code, setCookie: [] };
}
const open = (path: string, b = new Browser()) => fetch(API + path, { headers: { cookie: [...b.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } });
const picture = (width = 1600, height = 900) => sharp({ create: { width, height, channels: 3, background: '#3a7' } }).withExif({ IFD0: { Copyright: 'SECRET-PLACE' } }).jpeg().toBuffer();

let categoryId = 0, brandId = 0, photoId = 0;
async function product(extra: Record<string, unknown> = {}, stock = 20) {
  const { product: p } = ok(await owner.post('/api/admin/products', { code: `P-${++n}`, name: { en: `Item ${n}` }, categoryId, mrpPaise: 100000, dpPaise: 80000, gstBp: 1800, hsnCode: '21069099', isPublished: true, ...extra }));
  if (stock) ok(await owner.post(`/api/admin/products/${p.id}/stock`, { requestId: randomUUID(), quantity: stock, reason: 'purchase' }));
  return p;
}

before(async () => {
  if ((await owner.login(OWNER, PW)).status !== 200) { ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)); ok(await owner.post('/api/auth/password', { newPassword: PW })); }
  if (!(await q(`select 1 from plan_versions where status = 'active'`)).length) {
    await q(`update plan_versions set orange_min_paise = 200000, week_closes_on = 7, red_valid_days = 15, orange_upgrade_days = 30, tds_bp = 200, effective_from = '2020-01-01'`); await q(`update plan_versions set status = 'active'`);
  }
  if (!(await q('select 1 from members')).length) await member('green');
  categoryId = ok(await owner.post('/api/admin/catalogue/categories', { name: { en: 'Health', hi: 'स्वास्थ्य' } })).item.id;
  brandId = ok(await owner.post('/api/admin/catalogue/brands', { name: 'Vedika' })).item.id;
  photoId = ok(await upload(owner, 'product', await picture())).file.id;
});
after(() => db.end());

test('a product photo becomes small, loses hidden details, and opens for everyone', async () => {
  const res = await open(`/api/files/${photoId}`), data = Buffer.from(await res.arrayBuffer()), meta = await sharp(data).metadata();
  assert.equal(res.status, 200); assert.equal(meta.format, 'webp'); assert.equal(meta.width, 1200); assert.equal(meta.exif, undefined); assert.ok(!data.includes('SECRET-PLACE'));
  assert.match(res.headers.get('cache-control')!, /immutable/); assert.match(res.headers.get('content-security-policy')!, /sandbox/);
  assert.equal((await sharp(Buffer.from(await (await open(`/api/files/${photoId}?size=small`)).arrayBuffer())).metadata()).width, 400);
});
test('files that are not photos are refused', async () => {
  for (const bad of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', '<html></html>', '%PDF-1.7 hello', 'GIF89a']) refused(await upload(owner, 'product', bad), 400, 'NOT_A_PHOTO');
  refused(await upload(owner, 'product', (await picture()).subarray(0, 900)), 400, 'NOT_A_PHOTO'); refused(await upload(owner, 'product', ''), 400, 'NO_FILE');
  refused(await upload(owner, 'product', Buffer.alloc(8_000_001)), 413, 'TOO_LARGE'); refused(await upload(owner, 'other', 'x'), 400, 'CHECK_DETAILS');
});
test('each kind of file is only for the right people', async () => {
  const photo = await picture(300, 300), staff = await admin(['products:view']), cust = await customer(), m = await member('red'), kyc = await admin(['kyc:view']), corrector = await admin(['members:correct_profile']);
  for (const [b, purpose] of [[staff.b, 'product'], [cust.b, 'product'], [m.b, 'proof'], [cust.b, 'kyc'], [owner, 'kyc'], [staff.b, 'content']] as const) refused(await upload(b, purpose, photo), 403, 'NOT_ALLOWED');
  refused(await upload(new Browser(), 'kyc', photo), 401, 'LOGIN_NEEDED');
  const paper = ok(await upload(m.b, 'kyc', photo)).file.id, proof = ok(await upload(corrector.b, 'proof', '%PDF-1.7 made-up paper')).file.id;
  const own = await open(`/api/files/${paper}`, m.b); assert.equal(own.status, 200); assert.equal(own.headers.get('cache-control'), 'no-store'); assert.equal(own.headers.get('content-type'), 'image/jpeg');
  for (const b of [new Browser(), cust.b, staff.b, corrector.b, (await member('green')).b]) assert.equal((await open(`/api/files/${paper}`, b)).status, 404);
  assert.equal((await open(`/api/files/${paper}`, kyc.b)).status, 200); assert.equal((await q(`select count(*)::int c from audit_log where action = 'private_file_opened' and entity_id = $1 and admin_id = $2`, [String(paper), kyc.id]))[0].c, 1);
  assert.equal((await open(`/api/files/${proof}`, kyc.b)).status, 404); assert.match((await open(`/api/files/${proof}`, corrector.b)).headers.get('content-disposition')!, /^attachment/);
  const viewer = await admin(['members:switch_login']); ok(await viewer.b.post(`/api/admin/members/${m.id}/switch-login`)); assert.equal((await open(`/api/files/${paper}`, viewer.b)).status, 404); refused(await upload(viewer.b, 'kyc', photo), 403, 'VIEW_ONLY');
  refused(await owner.post('/api/admin/products', { code: 'X-KYC', name: { en: 'X' }, categoryId, photoIds: [paper] }), 400, 'PHOTO_NOT_FOUND');
});
test('categories and brands', async () => {
  const add = (kind: string, body: unknown) => owner.post(`/api/admin/catalogue/${kind}`, body), tea = ok(await add('categories', { name: { en: 'Tea' }, parentId: categoryId, photoId })).item; assert.equal(tea.slug, 'tea'); assert.match(tea.photoUrl, /files/);
  assert.equal(ok(await add('categories', { name: { en: 'TEA!' } })).item.slug, 'tea-2');
  refused(await add('categories', { name: { en: 'Green tea' }, parentId: tea.id }), 409, 'TOO_DEEP'); refused(await owner.patch(`/api/admin/catalogue/categories/${categoryId}`, { parentId: tea.id }), 409, 'TOO_DEEP'); refused(await add('categories', { name: { en: 'X' }, parentId: 99999 }), 404, 'NOT_FOUND');
  refused(await add('brands', { name: 'Vedika' }), 409, 'NAME_USED'); refused(await add('categories', { name: { hi: 'x' } }), 400, 'CHECK_DETAILS'); refused(await add('categories', {}), 400, 'CHECK_DETAILS'); refused(await add('admins', { name: 'x' }), 404, 'NOT_FOUND'); refused(await add('brands', { name: 'Y', slug: 'x' }), 400, 'CHECK_DETAILS');
  const all = ok(await owner.get('/api/admin/catalogue')); assert.ok(all.categories.some((c: any) => c.parentId === categoryId)); assert.deepEqual(all.gstRates, [0, 500, 1800, 4000]);
  const viewer = await admin(['products:view']); ok(await viewer.b.get('/api/admin/catalogue')); refused(await viewer.b.post('/api/admin/catalogue/brands', { name: 'Z' }), 403, 'NOT_ALLOWED'); refused(await viewer.b.patch(`/api/admin/catalogue/brands/${brandId}`, { name: 'Z' }), 403, 'NOT_ALLOWED');
});
test('a product is sold only when everything is filled', async () => {
  const { product: p } = ok(await owner.post('/api/admin/products', { code: ' tea-01 ', name: { en: 'Tulsi Tea', gu: 'તુલસી ચા' }, categoryId, photoIds: [photoId] }));
  assert.equal(p.code, 'TEA-01'); assert.equal(p.slug, 'tulsi-tea-tea-01'); assert.deepEqual(p.missing, ['MRP', 'DP', 'GST rate', 'HSN code']); assert.equal(p.isPublished, false); assert.equal(p.photoUrls.length, 1);
  const change = (body: unknown) => owner.patch(`/api/admin/products/${p.id}`, body); refused(await change({ isPublished: true }), 400, 'VALUES_MISSING');
  refused(await change({ mrpPaise: 100, dpPaise: 200 }), 400, 'DP_TOO_HIGH'); refused(await change({ gstBp: 1234 }), 400, 'WRONG_GST'); for (const bad of [{ mrpPaise: 10.5 }, { mrpPaise: -1 }, { hsnCode: '12' }, { stock: 5 }, { slug: 'x' }, { photoIds: [photoId, photoId] }]) refused(await change(bad), 400, 'CHECK_DETAILS');
  refused(await change({ categoryId: 99999 }), 404, 'NOT_FOUND'); refused(await change({ brandId: 99999 }), 404, 'NOT_FOUND'); refused(await new Browser().get(`/api/store/products/${p.slug}`), 404, 'NOT_FOUND');
  const now = ok(await change({ mrpPaise: 25000, dpPaise: 20000, gstBp: 500, hsnCode: '0902', brandId, isPublished: true, name: { en: 'Tulsi Green Tea' }, tags: ['Herbal', 'herbal'], attributes: { Weight: '100 g' } })).product;
  assert.equal(now.slug, p.slug); assert.deepEqual(now.tags, ['herbal']); refused(await change({ mrpPaise: null }), 400, 'VALUES_MISSING'); refused(await change({ dpPaise: 25001 }), 400, 'DP_TOO_HIGH');
  refused(await owner.post('/api/admin/products', { code: 'TEA-01', name: { en: 'Other' }, categoryId }), 409, 'CODE_USED');
  ok(await change({ mrpPaise: 26000 })); const [log] = await q(`select old_values o, new_values n from audit_log where action = 'product_changed' and entity_id = $1 order by id desc limit 1`, [String(p.id)]); assert.deepEqual(log, { o: { mrpPaise: 25000 }, n: { mrpPaise: 26000 } });
  const viewer = await admin(['products:view']), maker = await admin(['products:create']); ok(await viewer.b.get(`/api/admin/products/${p.id}`)); refused(await viewer.b.patch(`/api/admin/products/${p.id}`, { mrpPaise: 1 }), 403, 'NOT_ALLOWED'); refused(await maker.b.patch(`/api/admin/products/${p.id}`, { mrpPaise: 1 }), 403, 'NOT_ALLOWED');
  refused(await viewer.b.post('/api/admin/products', {}), 403, 'NOT_ALLOWED'); refused(await viewer.b.post(`/api/admin/products/${p.id}/stock`, {}), 403, 'NOT_ALLOWED'); refused(await (await customer()).b.get('/api/admin/products'), 403, 'NOT_ALLOWED');
});
test('stock: double taps count once, and many changes at once add up', async () => {
  const p = await product({ lowStockAt: 5 }, 0), at = `/api/admin/products/${p.id}/stock`, change = (quantity: number, more = {}) => owner.post(at, { requestId: randomUUID(), quantity, reason: quantity > 0 ? 'purchase' : 'correction', note: 'counted again', ...more });
  assert.ok(ok(await owner.get('/api/admin/products?stock=low')).products.some((x: any) => x.id === p.id)); const same = { requestId: randomUUID() };
  const all = await Promise.all([...Array.from({ length: 5 }, () => change(10, same)), ...Array.from({ length: 20 }, () => change(1))]); all.forEach(ok);
  assert.equal(ok(await change(-3)).stock, 27); await q('update products set reserved = 20 where id = $1', [p.id]); refused(await change(-8), 409, 'NOT_ENOUGH_STOCK'); assert.equal(ok(await change(-7)).available, 0);
  refused(await change(-1, { reason: 'purchase' }), 400, 'CHECK_DETAILS'); refused(await change(-1, { note: '' }), 400, 'CHECK_DETAILS'); refused(await change(0), 400, 'CHECK_DETAILS'); refused(await owner.post(`/api/admin/products/${(await product({}, 0)).id}/stock`, { ...same, quantity: 1, reason: 'purchase' }), 409, 'REQUEST_USED');
  const h = ok(await owner.get(at)); assert.equal(h.changes.length, 23); assert.equal(h.changes[0].stockAfter, 20); assert.equal(h.changes[0].adminName, 'Test Owner'); assert.equal(h.changes.reduce((t: number, c: any) => t + c.quantity, 0), h.stock);
});
test('DP is shown only to members who can use it', async () => {
  const p = await product({ name: { en: 'Secret Price Oil' } }), cust = await customer(), red = await member('red'), orange = await member('orange'), green = await member('green');
  for (const [b, dp] of [[new Browser(), false], [cust.b, false], [red.b, false], [owner, false], [orange.b, true], [green.b, true]] as const) for (const path of [`/api/store/products/${p.slug}`, '/api/store/products?search=secret', '/api/store/home']) {
    const text = JSON.stringify(ok(await b.get(path))); assert.equal(text.includes('dpPaise'), dp, path); assert.ok(text.includes('mrpPaise')); assert.ok(!/"stock"|reserved|hsn/i.test(text));
  }
  for (const [b, type, dp] of [[cust.b, 'MRP', undefined], [red.b, 'MRP', undefined], [orange.b, 'CHOOSE', 160000], [green.b, 'DP', 160000]] as const) { const cart = ok(await b.put(`/api/cart/items/${p.id}`, { quantity: 2 })); assert.equal(cart.priceType, type); assert.equal(cart.mrpTotalPaise, 200000); assert.equal(cart.dpTotalPaise, dp); assert.equal(JSON.stringify(cart).includes('dp'), dp !== undefined); }
});
test('the shop: search in three languages, filters, sorting and pages', async () => {
  const shop = new Browser(), find = async (s: string) => ok(await shop.get('/api/store/products?' + s)), sub = ok(await owner.post('/api/admin/catalogue/categories', { name: { en: 'Soap' }, parentId: categoryId })).item.id;
  for (let i = 0; i < 60; i++) await product({ name: { en: `Neem Soap ${i}`, hi: `नीम साबुन ${i}`, gu: `લીમડો સાબુ ${i}` }, categoryId: sub, brandId: i % 2 ? brandId : null, mrpPaise: 5000 + (i % 7) * 100, dpPaise: 4000, tags: i % 3 ? [] : ['winter'] }, i % 5 ? 1 : 0);
  for (const s of ['neem', 'NEEM soap 59', 'साबुन', encodeURIComponent('લીમડો')]) assert.ok((await find('search=' + s)).products.length > 0, s);
  assert.equal((await find('search=vedika neem')).products.length, 24); assert.equal((await find('search=neem rocket')).products.length, 0); assert.equal((await find('search=%25')).products.length, 0); assert.equal((await find('search=_')).products.length, 0);
  for (const sort of ['new', 'price_low', 'price_high']) { const seen: any[] = []; let after: string | null = null; do { const r: any = await find(`category=${sub}&sort=${sort}${after ? `&after=${after}` : ''}`); assert.ok(r.products.length <= 24); seen.push(...r.products); after = r.next; } while (after);
    assert.equal(new Set(seen.map(p => p.id)).size, 60); assert.equal(seen.length, 60); if (sort !== 'new') { const prices = seen.map(p => p.mrpPaise); assert.deepEqual(prices, [...prices].sort((a, b) => sort === 'price_low' ? a - b : b - a)); } }
  assert.ok((await find(`category=${categoryId}&search=neem`)).products.length > 0); assert.ok((await find(`category=${sub}&minPaise=5100&maxPaise=5200`)).products.every((p: any) => p.mrpPaise >= 5100 && p.mrpPaise <= 5200)); assert.ok((await find(`category=${sub}&inStock=true`)).products.every((p: any) => p.inStock)); assert.equal((await find(`category=${sub}&tag=winter`)).products.length, 20);
  refused(await shop.get('/api/store/products?after=5_5_5'), 400, 'CHECK_DETAILS'); refused(await shop.get('/api/store/products?sort=price_low&after=5'), 400, 'WRONG_PAGE'); refused(await shop.get('/api/store/products?sort=cheap'), 400, 'CHECK_DETAILS');
  ok(await shop.post('/api/auth/language', { language: 'hi' })); assert.match((await find('search=neem')).products[0].name, /नीम/); const home = ok(await shop.get('/api/store/home')); assert.ok(home.categories.some((c: any) => c.name === 'स्वास्थ्य')); assert.ok(home.newProducts.length === 12 && home.brands.length > 0);
});
test('flavours and sizes: typed once, sold one by one, and shown as one card', async () => {
  const W = (en: string, more = {}) => ({ en, ...more }), opt = (flavour: string, size: string, hi?: string) => [{ name: W('Flavour', { hi: 'स्वाद' }), value: W(flavour, hi ? { hi } : {}) }, { name: W('Size'), value: W(size) }];
  const first = await product({ name: W('Whey Zest', { hi: 'व्हे ज़ेस्ट' }), mrpPaise: 90000, dpPaise: 70000, tags: ['gym'], photoIds: [photoId], options: opt('Mango', '500 g', 'आम') }, 5), at = `/api/admin/products/${first.id}`;
  const add = (body: object) => owner.post('/api/admin/products', { variantOf: first.id, isPublished: true, ...body }), change = (id: number, body: object) => owner.patch(`/api/admin/products/${id}`, body), read = async (id: number) => ok(await owner.get(`/api/admin/products/${id}`)).product;
  assert.deepEqual([first.name, first.fullName, first.variants.length], [W('Whey Zest', { hi: 'व्हे ज़ेस्ट' }), W('Whey Zest (Mango, 500 g)', { hi: 'व्हे ज़ेस्ट (आम, 500 g)' }), 1]);
  // Only what is different is typed. The rest is copied from the first one
  const big = ok(await add({ code: 'wz-m-1k', mrpPaise: 160000, dpPaise: 120000, options: opt('Mango', '1 kg') })).product, choco = ok(await add({ code: 'wz-c-500', mrpPaise: 80000, dpPaise: 60000, options: opt('Chocolate', '500 g') })).product;
  assert.deepEqual([big.fullName.en, big.gstBp, big.hsnCode, big.photoIds, big.tags, big.stock, big.groupId === first.groupId], ['Whey Zest (Mango, 1 kg)', first.gstBp, first.hsnCode, [photoId], ['gym'], 0, true]); assert.equal(choco.variants.length, 3); assert.equal(choco.slug, 'whey-zest-wz-c-500');
  ok(await owner.post(`/api/admin/products/${choco.id}/stock`, { requestId: randomUUID(), quantity: 4, reason: 'purchase' }));
  // Mistakes
  refused(await add({ code: 'WZ-X', options: opt('mango', '1 KG') }), 409, 'VARIANT_USED'); refused(await add({ code: 'WZ-X' }), 400, 'CHECK_DETAILS'); refused(await add({ options: opt('Rose', '1 kg') }), 400, 'CHECK_DETAILS'); refused(await add({ code: 'WZ-X', options: opt('Rose', '1 kg').slice(0, 1) }), 409, 'OTHER_OPTIONS'); refused(await add({ code: 'WZ-X', options: [...opt('Rose', '1 kg')].reverse() }), 409, 'OTHER_OPTIONS');
  const alone = await product({ name: W('Plain Shaker') }); refused(await owner.post('/api/admin/products', { variantOf: alone.id, code: 'WZ-X', options: opt('Rose', '1 kg') }), 409, 'OPTIONS_MISSING'); refused(await change(first.id, { options: [opt('a', 'b')[0], opt('a', 'b')[0]] }), 400, 'CHECK_DETAILS'); refused(await change(first.id, { variantOf: big.id, options: opt('a', 'b') }), 409, 'HAS_VARIANTS'); refused(await add({ code: 'WZ-X', variantOf: 99999999, options: opt('Rose', '1 kg') }), 404, 'NOT_FOUND');
  // One card in every list, also with filters, sorting and pages. The card is the one that fits
  const shop = new Browser(), find = async (s: string, b = shop) => ok(await b.get('/api/store/products?' + s)).products.filter((p: any) => /Whey/.test(p.name)), one = async (s: string, b = shop) => { const l = await find(s, b); assert.equal(l.length, 1, s); return l[0]; };
  for (const [s, id] of [['search=whey', choco.id], ['search=whey&sort=price_low', choco.id], ['search=whey&sort=price_high', big.id], ['search=mango%20whey&sort=price_low', first.id], ['tag=gym&minPaise=100000', big.id], ['search=whey&inStock=true&sort=price_high', first.id]] as const) assert.equal((await one(s)).id, id, s);
  const card = await one('search=whey'); assert.deepEqual([card.name, card.variants, card.inStock], ['Whey Zest', { count: 3, fromMrpPaise: 80000 }, true]); assert.equal((await one('search=whey', (await member('green')).b)).variants.fromDpPaise, 60000); assert.equal((await find('search=whey&minPaise=500000')).length, 0);
  // The product page: what this one is, and all the others to choose from
  const page = ok(await shop.get(`/api/store/products/${big.slug}`)).product; assert.deepEqual([page.name, page.options, page.variants.map((v: any) => [v.id, v.options.map((o: any) => o.value).join(), v.mrpPaise, v.inStock])], ['Whey Zest', [{ name: 'Flavour', value: 'Mango' }, { name: 'Size', value: '1 kg' }], [[first.id, 'Mango,500 g', 90000, true], [big.id, 'Mango,1 kg', 160000, false], [choco.id, 'Chocolate,500 g', 80000, true]]]); assert.ok(!JSON.stringify(page).includes('pPaise":70000'));
  // The cart keeps each one apart, with its full name and its own stock
  const cust = await customer(); ok(await cust.b.put(`/api/cart/items/${first.id}`, { quantity: 2 })); refused(await cust.b.put(`/api/cart/items/${big.id}`, { quantity: 1 }), 409, 'NOT_ENOUGH_STOCK'); const cart = ok(await cust.b.put(`/api/cart/items/${choco.id}`, { quantity: 1 })); assert.deepEqual([cart.items.map((i: any) => i.name), cart.mrpTotalPaise], [['Whey Zest (Mango, 500 g)', 'Whey Zest (Chocolate, 500 g)'], 260000]);
  // The common name, text, category and tags change for all. Prices do not
  ok(await change(choco.id, { name: W('Whey Zing'), tags: ['protein'], description: W('Good after sport'), mrpPaise: 81000 })); const after = await read(big.id); assert.deepEqual([after.name.en, after.fullName.en, after.tags, after.description, after.mrpPaise], ['Whey Zing', 'Whey Zing (Mango, 1 kg)', ['protein'], W('Good after sport'), 160000]); assert.equal((await find('search=zing')).length, 1); assert.equal((await find('search=zest')).length, 0);
  // A better word for an option counts for all, and hiding one keeps the others
  ok(await change(first.id, { options: [{ name: W('Taste'), value: W('Alphonso Mango') }, { name: W('Size'), value: W('500 g') }] })); assert.deepEqual((await read(choco.id)).options.map((o: any) => o.name.en), ['Taste', 'Size']); ok(await change(big.id, { isPublished: false })); assert.equal((await one('search=zing')).variants.count, 2); assert.equal(ok(await shop.get(`/api/store/products/${choco.slug}`)).product.variants.length, 2);
  // An older product joins the group, and leaves it again
  const joined = ok(await change(alone.id, { variantOf: first.id, options: [{ name: W('Taste'), value: W('Plain') }, { name: W('Size'), value: W('250 g') }] })).product; assert.deepEqual([joined.fullName.en, joined.tags, joined.variants.length, joined.mrpPaise], ['Whey Zing (Plain, 250 g)', ['protein'], 4, alone.mrpPaise]);
  const left = ok(await change(alone.id, { options: null, name: W('Plain Shaker') })).product; assert.deepEqual([left.groupId, left.options, left.fullName.en, left.variants], [null, null, 'Plain Shaker', []]);
  for (const id of [big.id, choco.id]) ok(await change(id, { options: null })); assert.equal((await one('search=zing%20mango')).variants, null); ok(await change(first.id, { options: null })); assert.equal((await q('select count(*)::int c from product_groups where id = $1', [first.groupId]))[0].c, 0); void at;
  // Many staff at once: the same flavour is saved only once, and everyone gets an answer
  const base = await product({ name: W('Rush Bar'), options: [{ name: W('Flavour'), value: W('Nut') }] }), rush = await Promise.all(Array.from({ length: 8 }, (_, i) => owner.post('/api/admin/products', { variantOf: base.id, code: `RUSH-${i}`, options: [{ name: W('Flavour'), value: W(i < 4 ? 'Date' : `F${i}`) }] })));
  assert.deepEqual(rush.map(r => r.status).sort(), [200, 200, 200, 200, 200, 409, 409, 409]); assert.equal((await read(base.id)).variants.length, 6);
});
test('turning off a product, category or brand hides it everywhere', async () => {
  const cat = ok(await owner.post('/api/admin/catalogue/categories', { name: { en: 'Oils' } })).item.id, brand = ok(await owner.post('/api/admin/catalogue/brands', { name: 'Sunrise' })).item.id, p = await product({ categoryId: cat, brandId: brand }), cust = await customer();
  ok(await cust.b.put(`/api/cart/items/${p.id}`, { quantity: 1 })); ok(await cust.b.put(`/api/store/wishlist/${p.id}`, { saved: true }));
  for (const [path, off, on] of [[`products/${p.id}`, { isPublished: false }, { isPublished: true }], [`catalogue/categories/${cat}`, { isActive: false }, { isActive: true }], [`catalogue/brands/${brand}`, { isActive: false }, { isActive: true }]] as const) {
    ok(await owner.patch(`/api/admin/${path}`, off)); refused(await cust.b.get(`/api/store/products/${p.slug}`), 404, 'NOT_FOUND'); refused(await cust.b.put(`/api/cart/items/${p.id}`, { quantity: 2 }), 404, 'NOT_FOUND');
    const cart = ok(await cust.b.get('/api/cart')); assert.equal(cart.items[0].problem, 'NOT_SOLD'); assert.equal(cart.canOrder, false); assert.equal(cart.mrpTotalPaise, 0); assert.equal(ok(await cust.b.get('/api/store/wishlist')).products.length, 0);
    ok(await owner.patch(`/api/admin/${path}`, on)); assert.equal(ok(await cust.b.get('/api/cart')).canOrder, true);
  }
});
test('the cart follows today\'s price and stock', async () => {
  const p = await product({}, 5), a = await customer(), c = await customer(), at = `/api/cart/items/${p.id}`, set = (quantity: number) => a.b.put(at, { quantity });
  refused(await set(6), 409, 'NOT_ENOUGH_STOCK'); for (const bad of [-1, 1.5, 100, '2']) refused(await a.b.put(at, { quantity: bad }), 400, 'CHECK_DETAILS'); refused(await a.b.put('/api/cart/items/99999', { quantity: 1 }), 404, 'NOT_FOUND');
  await Promise.all([1, 2, 3, 3, 3].map(async x => ok(await set(x)))); ok(await set(5)); ok(await set(5)); const cart = ok(await a.b.get('/api/cart')); assert.equal(cart.items.length, 1); assert.equal(cart.mrpTotalPaise, 500000); assert.equal(cart.items[0].onlyLeft, 5);
  assert.deepEqual(ok(await c.b.get('/api/cart')).items, []); ok(await owner.patch(`/api/admin/products/${p.id}`, { mrpPaise: 90000 })); assert.equal(ok(await a.b.get('/api/cart')).mrpTotalPaise, 450000);
  ok(await owner.post(`/api/admin/products/${p.id}/stock`, { requestId: randomUUID(), quantity: -3, reason: 'correction', note: 'broken' })); assert.equal(ok(await a.b.get('/api/cart')).items[0].problem, 'NOT_ENOUGH'); assert.equal(ok(await set(0)).items.length, 0); ok(await set(0));
  refused(await owner.get('/api/cart'), 403, 'NOT_ALLOWED'); refused(await new Browser().get('/api/cart'), 401, 'LOGIN_NEEDED');
  const many = await q('select id from products where is_published and stock > reserved limit 60'); const results = await Promise.all(many.map(x => a.b.put(`/api/cart/items/${x.id}`, { quantity: 1 }))); assert.equal(results.filter(r => r.status === 200).length, 50); assert.equal(results.filter(r => r.code === 'CART_FULL').length, many.length - 50);
});
test('addresses are private, have one default, and take the city from the pincode', async () => {
  await q(`insert into pincodes values ('380001', 'Bhadra', 'Ahmedabad', '24') on conflict do nothing`); const a = await customer(), other = await customer(), m = await member('green'), home = { house: '12 Rose Society', area: 'Bhadra', city: 'Mumbai', stateCode: '27', pincode: '380001' };
  const first = ok(await a.b.post('/api/addresses', home)).address; assert.equal(first.city, 'Ahmedabad'); assert.equal(first.state, 'Gujarat'); assert.equal(first.isDefault, true); assert.equal(ok(await a.b.post('/api/addresses', home)).address.id, first.id);
  const second = ok(await a.b.post('/api/addresses', { ...home, house: '7 Lake Road', pincode: '400001', isDefault: true })).address; assert.equal(second.city, 'Mumbai'); const list = async () => ok(await a.b.get('/api/addresses')).addresses; assert.deepEqual((await list()).map((x: any) => [x.id, x.isDefault]), [[second.id, true], [first.id, false]]);
  for (const b of [other.b, m.b]) { refused(await b.patch(`/api/addresses/${first.id}`, { house: 'x' }), 404, 'NOT_FOUND'); refused(await b.del(`/api/addresses/${first.id}`), 404, 'NOT_FOUND'); } assert.deepEqual(ok(await m.b.get('/api/addresses')).addresses, []);
  await Promise.all([first.id, second.id, first.id, second.id].map(async id => ok(await a.b.patch(`/api/addresses/${id}`, { isDefault: true })))); assert.equal((await list()).filter((x: any) => x.isDefault).length, 1);
  assert.equal(ok(await a.b.patch(`/api/addresses/${first.id}`, { house: 'New House', isDefault: true })).address.house, 'New House'); ok(await a.b.del(`/api/addresses/${first.id}`)); assert.equal((await list())[0].isDefault, true);
  for (const bad of [{ pincode: '012345' }, { house: '' }, { stateCode: '99' }, { customerId: 1 }]) refused(await a.b.post('/api/addresses', { ...home, house: 'b', pincode: '400002', ...bad }), 400, 'CHECK_DETAILS');
  const many = await Promise.all(Array.from({ length: 14 }, (_, i) => a.b.post('/api/addresses', { ...home, house: `House ${i}` }))); assert.equal(many.filter(r => r.status === 200).length, 9); assert.equal(many.filter(r => r.code === 'LIST_FULL').length, 5);
});
test('the wishlist belongs to one customer', async () => {
  const p = await product(), a = await customer(), c = await customer(), at = `/api/store/wishlist/${p.id}`; ok(await a.b.put(at, { saved: true })); ok(await a.b.put(at, { saved: true }));
  assert.deepEqual(ok(await a.b.get('/api/store/wishlist')).products.map((x: any) => x.id), [p.id]); assert.deepEqual(ok(await c.b.get('/api/store/wishlist')).products, []); ok(await a.b.put(at, { saved: false })); assert.deepEqual(ok(await a.b.get('/api/store/wishlist')).products, []); refused(await (await member('green')).b.get('/api/store/wishlist'), 403, 'NOT_ALLOWED');
});
test('a customer registers, logs in, and gets help from staff', async () => {
  const c = await customer({ email: 'Neha@Example.test' }), me = ok(await c.b.get('/api/auth/me')); assert.deepEqual([me.kind, me.name, me.loginName, me.email], ['customer', 'Neha Desai', c.phone, 'neha@example.test']);
  const send = (extra: object) => new Browser().post('/api/store/register', { fullName: 'A Person', mobile: nextMobile(), password: PW, ...extra }); refused(await send({ mobile: c.phone }), 409, 'MOBILE_USED'); refused(await send({ password: '12345678' }), 400, 'WEAK_PASSWORD'); for (const bad of [{ mobile: '123' }, { fullName: '1' }, { email: 'x' }, { isBlocked: false }]) refused(await send(bad), 400, 'CHECK_DETAILS');
  ok(await new Browser().login(c.phone, PW, 'customer')); refused(await c.b.get('/api/member/profile'), 403, 'NOT_ALLOWED'); refused(await c.b.get('/api/admin/customers'), 403, 'NOT_ALLOWED');
  const viewer = await admin(['retail_customers:view']), editor = await admin(['retail_customers:edit']), helper = await admin(['retail_customers:reset_password']), at = `/api/admin/customers/${c.id}`; await q('update logins set password_hash = (select password_hash from logins where login_name = $1) where id in (select login_id from admins where id = $2)', [OWNER, helper.id]);
  assert.equal(ok(await viewer.b.get(`/api/admin/customers?search=${c.phone}`)).customers[0].id, c.id); assert.ok(ok(await viewer.b.get('/api/admin/customers?search=neha')).customers.length > 0); ok(await viewer.b.get(at)); refused(await viewer.b.patch(at, { blocked: true, reason: 'test' }), 403, 'NOT_ALLOWED'); refused(await editor.b.post(`${at}/one-time-password`, { password: PW, reason: 'x' }), 403, 'NOT_ALLOWED');
  const { oneTimePassword } = ok(await helper.b.post(`${at}/one-time-password`, { password: PW, reason: 'Called back' })); refused(await c.b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login(c.phone, PW, 'customer'), 401, 'WRONG_LOGIN');
  ok(await c.b.login(c.phone, oneTimePassword, 'customer')); refused(await c.b.get('/api/cart'), 403, 'SET_NEW_PASSWORD'); ok(await c.b.post('/api/auth/password', { newPassword: 'Blue-Kite-7788' })); ok(await c.b.get('/api/cart'));
  assert.equal(ok(await editor.b.patch(at, { blocked: true, reason: 'Fake orders' })).customer.isBlocked, true); refused(await c.b.get('/api/cart'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login(c.phone, 'Blue-Kite-7788', 'customer'), 403, 'ACCOUNT_BLOCKED'); refused(await helper.b.post(`${at}/one-time-password`, { password: PW, reason: 'Called back' }), 409, 'CUSTOMER_BLOCKED'); ok(await editor.b.patch(at, { blocked: false, reason: 'Checked' }));
  assert.ok(!(await q('select audit_log::text t from audit_log')).some(r => r.t.includes(oneTimePassword) || r.t.includes(PW)));
});
test('staff correct the name, mobile number and email of a customer', async () => {
  const c = await customer({ email: 'old@example.test' }), other = await customer(), viewer = await admin(['retail_customers:view']), editor = await admin(['retail_customers:edit']), at = `/api/admin/customers/${c.id}`, reason = 'Asked by phone', phone = nextMobile(), fix = (changes: object, more = {}) => editor.b.patch(at, { changes, reason, ...more });
  refused(await viewer.b.patch(at, { changes: { fullName: 'Asha Mehta' }, reason }), 403, 'NOT_ALLOWED'); refused(await c.b.patch(at, { changes: { fullName: 'Asha Mehta' }, reason }), 403, 'NOT_ALLOWED');
  for (const bad of [{ mobile: '123' }, { fullName: '1' }, { email: 'x' }, { isBlocked: true }, { password: 'x' }]) refused(await fix(bad), 400, 'CHECK_DETAILS');
  refused(await fix({ fullName: 'Asha Mehta' }, { reason: undefined }), 400, 'CHECK_DETAILS'); refused(await fix({ fullName: 'Asha Mehta' }, { blocked: true }), 400, 'CHECK_DETAILS'); refused(await editor.b.patch(at, { reason }), 400, 'CHECK_DETAILS'); refused(await editor.b.patch('/api/admin/customers/999999999', { changes: { fullName: 'Asha Mehta' }, reason }), 404, 'NOT_FOUND');
  refused(await fix({}), 400, 'NOTHING_TO_CHANGE'); refused(await fix({ mobile: c.phone }), 400, 'NOTHING_TO_CHANGE');
  // A name or an email changes nothing about the login.
  const seen = ok(await fix({ fullName: '  Asha   Mehta ', email: 'New@Example.test' })).customer; assert.deepEqual([seen.name, seen.email, seen.mobile], ['Asha Mehta', 'new@example.test', c.phone]); assert.equal(ok(await c.b.get('/api/auth/me')).name, 'Asha Mehta');
  // The mobile number of another customer is refused, and nothing is half saved.
  refused(await fix({ fullName: 'Not Saved', mobile: other.phone }), 409, 'MOBILE_USED'); assert.equal(ok(await viewer.b.get(at)).customer.name, 'Asha Mehta'); ok(await c.b.get('/api/auth/me'));
  // A new number: logged out everywhere, the old number does not work, the new number works with the same password.
  assert.equal(ok(await fix({ mobile: phone })).customer.mobile, phone); refused(await c.b.get('/api/auth/me'), 401, 'LOGIN_NEEDED'); refused(await new Browser().login(c.phone, PW, 'customer'), 401, 'WRONG_LOGIN'); assert.equal(ok(await new Browser().login(phone, PW, 'customer')).kind, 'customer');
  assert.equal(ok(await fix({ email: null })).customer.email, null); ok(await new Browser().post('/api/store/register', { fullName: 'Somebody New', mobile: c.phone, password: PW }));      // the old number is free again
  const free = nextMobile(), both = await Promise.all([at, `/api/admin/customers/${other.id}`].map(path => editor.b.patch(path, { changes: { mobile: free }, reason }))); assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  const log = await q(`select old_values old, new_values new, reason, admin_id from audit_log where action = 'customer_corrected' and entity_id = $1 order by id`, [String(c.id)]); assert.deepEqual([log[0].old, log[0].new, log[0].reason, log[0].admin_id], [{ email: 'old@example.test', fullName: 'Neha Desai' }, { email: 'new@example.test', fullName: 'Asha Mehta' }, reason, editor.id]); assert.deepEqual([log[1].old, log[1].new], [{ mobile: c.phone }, { mobile: phone }]);
});
test('a customer can join as a member, and both accounts are linked', async () => {
  const green = await member('green'), sponsor = ok(await green.b.get('/api/member/add-options?side=L')).link.code, c = await customer(), body = () => ({ code: sponsor, requestId: randomUUID(), linkToMyAccount: true, agreed: true, person: { fullName: 'Neha Desai', dateOfBirth: '1992-02-02', mobile: c.phone, pan: `QWEPA${1000 + ++n}K` } });
  refused(await new Browser().post('/api/join', body()), 401, 'LOGIN_NEEDED'); const made = ok(await c.b.post('/api/join', body())); assert.match(made.member.code, /^ALM/);
  const { customer: seen } = ok(await owner.get(`/api/admin/customers/${c.id}`)); assert.deepEqual(seen.memberAccounts.map((m: any) => m.code), [made.member.code]); assert.equal(ok(await c.b.get('/api/auth/me')).kind, 'customer');
});
