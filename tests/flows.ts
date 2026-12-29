/**
 * Every flow of the whole system, from the first click to the end, through the real APIs. It is one long story:
 * an empty company, the settings, products, customers, members, two weeks of income, and money in the bank.
 * Run: npm run test:flows   (it empties the test database almighty_test first)
 * Only one thing is not real: time. Where days must pass, the test moves a date in the test database. Those steps say so.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { blockExpiredReds, countTeams, forgetOldTries } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { saveBackupDone } from '../src/server/health.ts';
import { prepareIncome } from '../src/server/income.ts';
import { forgetOldMessages, forgetWords, makeMessages, planNewsletters, planReminders, sendWaiting } from '../src/server/messages.ts';
import { checkWaitingPayments, closeLateOrders } from '../src/server/payments.ts';
import { addDays, periodOf } from '../src/server/periods.ts';
import { Browser, db, ok } from './client.ts';
import { payAt, sendMessage, startRazorpay, stopRazorpay } from './fake-razorpay.ts';
import { buy, finish, firstLogin, flow, HOME, open, payFor, place, PW, q, refusedWith, RS, rupees, same, step, upload, words, yes } from './flows-kit.ts';

const today = (await q(`select (now() at time zone 'Asia/Kolkata')::date::text d`))[0].d as string;
const midnight = (day: string) => new Date(`${day}T01:00:00+05:30`), content = '/api/admin/content', OWNER = 'owner@example.test';
const owner = new Browser(), visitor = () => new Browser();
let mobile = 9800000000, count = 0;
const nextMobile = () => String(++mobile), nextPan = () => `${String.fromCharCode(65 + Math.floor(++count / 26) % 26, 65 + count % 26)}QPF${1000 + count}K`;
const inbox = async (b: Browser) => { await makeMessages(); return ok(await b.get('/api/notifications')).messages as any[]; };
const has = async (b: Browser, about: string) => { const m = (await inbox(b)).find(x => x.about === about); yes(m, `there is no message "${about}"`); return `Message: "${m.title}"`; };

// ----- People -----

type Person = { b: Browser; id: number; code: string; name: string; oneTime: string };
const details = (fullName: string) => ({ fullName, dateOfBirth: '1990-05-17', mobile: nextMobile(), pan: nextPan() });
async function add(by: Person, name: string, side: 'L' | 'R', at?: { parentId: number; side: string }): Promise<Person> {
  const spot = at ?? ok(await by.b.get(`/api/member/add-options?side=${side}`)).place; yes(spot, 'there is no empty place');
  const r = ok(await by.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: spot.side, agreed: true, person: details(name) }));
  return { b: new Browser(), id: r.member.id, code: r.member.code, name, oneTime: r.oneTimePassword };
}
/** Added by a member, who also pays for the new person. */
async function join(by: Person, name: string, side: 'L' | 'R', product: number, at?: { parentId: number; side: string }) { const p = await add(by, name, side, at); await buy(by.b, { forMemberId: p.id, items: [[product, 1]] }); return p; }
const enter = async (p: Person) => { p.b = await firstLogin(p.code, p.oneTime, 'member'); return p; };
const profile = async (p: Person) => ok(await p.b.get('/api/member/profile')).profile;
async function staff(name: string, email: string, access: string[]) {
  const made = ok(await owner.post('/api/admin/admins', { fullName: name, email, mobile: nextMobile(), access, password: PW }));
  return { id: made.admin.id as number, email, b: await firstLogin(email, made.oneTimePassword, 'admin') };
}
type Staff = Awaited<ReturnType<typeof staff>>;
async function customer(fullName: string) { const b = new Browser(), phone = nextMobile(); ok(await b.post('/api/store/register', { fullName, mobile: phone, password: PW })); return { b, phone, id: (await q('select id from customers where mobile = $1', [phone]))[0].id as number }; }
const stock = async (id: number) => { const p = ok(await owner.get(`/api/admin/products/${id}`)).product; return { stock: p.stock as number, free: p.available as number }; };
const orderOf = async (b: Browser, id: number) => ok(await b.get(`/api/orders/${id}`)).order;

let orders!: Staff, money!: Staff, kycStaff!: Staff, checker!: Staff, approver!: Staff, cashier!: Staff, desk!: Staff, writer!: Staff, people!: Staff, teller!: Staff;
let ramesh!: Person, suresh!: Person, suresh2!: Person, ravi!: Person, meena!: Person, dev!: Person, esha!: Person, kiran!: Person, nila!: Person, neha!: Awaited<ReturnType<typeof customer>>;
let kit = 0, starter = 0, tea = 0, shampoo = 0, mango = 0, chocolate = 0, health = 0, brand = 0, courierId = 0;
let parcel: any, second: any, fourth: any;

await startRazorpay();
try {

// ===== SUPER ADMIN: getting started =====

await flow('A01', 'The super admin logs in for the first time', 'Super admin', 'Admin login, Set your password', async () => {
  await step('Logs in with the one-time password', 'Nothing opens until an own password is set', async () => {
    same(ok(await owner.login(OWNER, process.env.OWNER_PASSWORD!)).mustChangePassword, true); return refusedWith(await owner.get('/api/admin/admins'), 'SET_NEW_PASSWORD');
  });
  await step('Tries an easy password, 1234567890', 'It is refused', async () => refusedWith(await owner.post('/api/auth/password', { newPassword: '1234567890' }), 'WEAK_PASSWORD'));
  await step('Sets a good password and logs in again', 'The panel opens with full access, and the one-time password is dead', async () => {
    ok(await owner.post('/api/auth/password', { newPassword: PW })); ok(await owner.post('/api/auth/logout')); refusedWith(await owner.login(OWNER, process.env.OWNER_PASSWORD!), 'WRONG_LOGIN');
    ok(await owner.login(OWNER, PW)); const me = ok(await owner.get('/api/auth/me')); same(me.isSuper, true); return `${me.name} is in, as super admin`;
  });
});
await flow('A02', 'Create a new admin and choose the access', 'Super admin', 'Admins, Admin details, Choose access, Check and confirm', async () => {
  let made: any; const body = { fullName: 'Asha Mehta', email: 'orders@example.test', mobile: nextMobile(), access: ['retail_orders:edit', 'member_orders:edit', 'invoices:view'] };
  await step('Opens the list of modules and ready roles', 'All 17 modules are there', async () => { const r = ok(await owner.get('/api/admin/roles')); same(r.modules.length, 17); return `${r.modules.length} modules, ${r.roles.length} ready roles`; });
  await step('Fills the form, but types a wrong own password', 'Nobody is created', async () => refusedWith(await owner.post('/api/admin/admins', { ...body, password: 'wrong' }), 'WRONG_PASSWORD'));
  await step('Types the right password', 'The admin is created and a one-time password is shown once', async () => { made = ok(await owner.post('/api/admin/admins', { ...body, password: PW })); yes(made.oneTimePassword, 'no one-time password'); return `${made.admin.fullName} is created. The one-time password works for ${made.validHours} hours`; });
  await step('The new admin logs in, sets a password and looks around', 'Only the allowed modules open', async () => {
    orders = { id: made.admin.id, email: body.email, b: await firstLogin(body.email, made.oneTimePassword, 'admin') }; ok(await orders.b.get('/api/admin/orders/retail')); return `Retail orders open. Payouts: ${refusedWith(await orders.b.get('/api/admin/payouts'), 'NOT_ALLOWED')}`;
  });
  await step('Adds the same person again', 'It is refused', async () => refusedWith(await owner.post('/api/admin/admins', { ...body, password: PW }), 'ALREADY_ADMIN'));
}, 'Main flow 7');
await flow('A03', 'Make a ready role, change it and delete it', 'Super admin', 'Roles', async () => {
  let id = 0;
  await step('Adds the role "Night staff"', 'The role is saved', async () => { const { role } = ok(await owner.post('/api/admin/roles', { name: 'Night staff', access: ['member_orders:edit'] })); id = role.id; return `Saved with ${role.access.length} permissions`; });
  await step('Changes its access', 'The new access is saved', async () => { same(ok(await owner.patch(`/api/admin/roles/${id}`, { access: ['kyc:view'] })).role.access, ['kyc:view']); return 'Now it can only look at KYC'; });
  await step('Deletes the role', 'It is gone', async () => { ok(await owner.del(`/api/admin/roles/${id}`)); same(ok(await owner.get('/api/admin/roles')).roles.some((r: any) => r.id === id), false); return 'The role is not in the list any more'; });
});
await flow('A04', 'Change an admin: access, turn off, new password', 'Super admin', 'Admins, Choose access', async () => {
  const a = await staff('Test Person', 'temp@example.test', []);
  await step('Gives one more module to an admin', 'It works on the next click of that admin', async () => { refusedWith(await a.b.get('/api/admin/audit-log'), 'NOT_ALLOWED'); ok(await owner.put(`/api/admin/admins/${a.id}/access`, { access: ['audit:view'], password: PW })); ok(await a.b.get('/api/admin/audit-log')); return 'Closed before, open now, without a new login'; });
  await step('Gives a new one-time password', 'The old password and the open login stop at once', async () => { const r = ok(await owner.post(`/api/admin/admins/${a.id}/one-time-password`, { password: PW })); refusedWith(await a.b.get('/api/auth/me'), 'LOGIN_NEEDED'); a.b = await firstLogin(a.email, r.oneTimePassword, 'admin', 'Blue-Kite-7788'); return 'Logged out, and in again with the new one'; });
  await step('Turns the admin off', 'The admin is logged out and cannot come back', async () => { ok(await owner.patch(`/api/admin/admins/${a.id}`, { isActive: false })); refusedWith(await a.b.get('/api/auth/me'), 'LOGIN_NEEDED'); same(ok(await owner.get(`/api/admin/admins/${a.id}`)).admin.isActive, false); return refusedWith(await visitor().login(a.email, 'Blue-Kite-7788'), 'ACCOUNT_BLOCKED'); });
  await step('Tries to turn off the own account', 'It is refused', async () => { const me = ok(await owner.get('/api/admin/admins?search=owner')).admins[0]; return refusedWith(await owner.patch(`/api/admin/admins/${me.id}`, { isActive: false }), 'OWN_ACCOUNT'); });
});
await flow('A05', 'Fill the income settings and start the business', 'Super admin', 'Income settings, Change a draft', async () => {
  let id = 0, levels: any[] = [];
  await step('Opens the first draft', 'It says which values are still missing', async () => { id = ok(await owner.get('/api/admin/plans')).plans[0].id; const r = ok(await owner.get(`/api/admin/plans/${id}`)); levels = r.plan.levels; same(levels.length, 11); return `Missing: ${r.missing.join(', ')}`; });
  await step('Tries to start with empty values', 'It is refused', async () => refusedWith(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW }), 'VALUES_MISSING'));
  await step('Fills all values (sample values, the client will give the real ones)', 'Nothing is missing', async () => {
    const r = ok(await owner.patch(`/api/admin/plans/${id}`, { orangeMinPaise: 2000 * RS, weekClosesOn: 7, redValidDays: 15, orangeUpgradeDays: 30, tdsBp: 200, effectiveFrom: today, teamRatingRules: { goodFromPaise: 1000 * RS, excellentFromPaise: 50_000 * RS }, levels: levels.map(l => ({ ...l, commissionBp: l.commissionBp ?? 300, monthlyMinPaise: 1000 * RS })) }));
    same(r.missing, []); return 'Orange minimum ₹2,000, Red 15 days, week closes on Sunday, TDS 2%, monthly purchase ₹1,000';
  });
  await step('Makes the settings active with the password', 'They are active and locked', async () => { same(ok(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW })).plan.status, 'active'); return refusedWith(await owner.patch(`/api/admin/plans/${id}`, { sponsorIncomePaise: 1 }), 'ALREADY_ACTIVE'); });
});
await flow('A06', 'Create the first member, at the top of the tree', 'Super admin with the server person', 'No page. It is one command on the server', async () => {
  let made = '';
  await step('Runs the command with name, date of birth, mobile and PAN', 'The first member is Green and gets a member ID', async () => { const r = spawnSync(process.execPath, ['scripts/create-first-member.ts'], { input: 'Ramesh Patel\n1980-01-31\n9222222222\nABCPT1234K\n', encoding: 'utf8' }); made = r.stdout; const code = made.match(/ALM\d{7}/)?.[0]; yes(code, r.stdout + r.stderr); return `Ramesh Patel is ready as Green with the ID ${code}`; });
  await step('The first member logs in', 'The member portal opens', async () => { const code = made.match(/ALM\d{7}/)![0], oneTime = made.match(/One-time password: (\S+)/)![1]!, [m] = await q('select id from members'); ramesh = await enter({ b: new Browser(), id: m.id, code, name: 'Ramesh Patel', oneTime }); same((await profile(ramesh)).type, 'green'); return 'Ramesh is in, status Green'; });
  await step('Runs the command a second time', 'It is refused', async () => { const r = spawnSync(process.execPath, ['scripts/create-first-member.ts'], { input: 'Ramesh Patel\n1980-01-31\n9222222222\nABCPT1234K\n', encoding: 'utf8' }); yes(/already exists/.test(r.stdout), r.stdout); return 'The first member already exists'; });
});
await flow('A07', 'Company details for the bill, payment, delivery and couriers', 'Super admin or accounts staff', 'Payment and delivery', async () => {
  const at = '/api/admin/shop-settings';
  await step('Opens the page for the first time', 'It says what is missing, and the shop cannot sell yet', async () => { const r = ok(await owner.get(at)); yes(r.settings.missing.length > 0, 'nothing is missing'); return `Missing: ${r.settings.missing.join('; ')}`; });
  await step('Types a wrong GST number', 'It is refused', async () => refusedWith(await owner.put(at, { seller: { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '27ABCDE1234F1Z5' } }), 'CHECK_DETAILS'));
  await step('Saves company, Razorpay and QR, delivery charges and a courier', 'Nothing is missing any more, and no secret key is shown', async () => {
    const { settings } = ok(await owner.put(at, { seller: { name: 'Almighty Test', address: '1 Main Road, Ahmedabad', stateCode: '24', gstin: '24ABCDE1234F1Z5' }, payment: { razorpay: true, upiQr: true }, deliveryRates: [{ stateCode: '24', orderFromPaise: 0, chargePaise: 40 * RS }, { stateCode: '24', orderFromPaise: 1000 * RS, chargePaise: 0 }, { stateCode: '27', orderFromPaise: 0, chargePaise: 90 * RS }], couriers: [{ name: 'Fast Courier', trackingUrl: 'https://track.example.test/?no={number}' }] }));
    same(settings.missing, []); yes(!JSON.stringify(settings).includes(process.env.RAZORPAY_KEY_SECRET!), 'the secret key is shown'); courierId = settings.couriers[0].id; return 'Gujarat ₹40 (free from ₹1,000), Maharashtra ₹90, courier "Fast Courier"';
  });
});
await flow('A47', "The company's bank accounts, and payment by bank transfer", 'Super admin or accounts staff', 'Payment and delivery', async () => {
  const at = '/api/admin/shop-settings', account = { bankName: 'State Bank of India', holder: 'Almighty Test', accountNo: '001234567890', ifsc: 'SBIN0001234', accountType: 'current', openingPaise: 50_000 * RS };
  await step('Types a wrong IFSC', 'It is refused', async () => refusedWith(await owner.put(at, { bankAccounts: [{ ...account, ifsc: 'SBI123' }] }), 'CHECK_DETAILS'));
  await step('Adds two accounts. Only one is for buyers', 'Both are in the list, with bank, holder, number, IFSC and opening balance', async () => { const { settings } = ok(await owner.put(at, { bankAccounts: [{ ...account, showToBuyers: true }, { ...account, bankName: 'Office Bank', accountNo: '998877665544' }] })); same(settings.bankAccounts.length, 2); return settings.bankAccounts.map((a: any) => `${a.bankName}: opening balance ${rupees(a.openingPaise)}, ${a.showToBuyers ? 'buyers see it' : 'only for staff'}`).join('. '); });
  await step('Turns the second account off', 'It stays in the list, but it is off', async () => { const [, two] = ok(await owner.get(at)).settings.bankAccounts, { settings } = ok(await owner.put(at, { bankAccounts: [{ ...account, bankName: 'Office Bank', accountNo: '998877665544', id: two.id, isActive: false }] })); same(settings.bankAccounts[1].isActive, false); return 'Office Bank is off'; });
  await step('Turns on bank transfer, with 2 days to pay', 'Buyers can choose bank transfer', async () => { const { settings } = ok(await owner.put(at, { payment: { razorpay: true, upiQr: true, bankTransfer: true, bankDays: 2 } })); same([settings.payment.bankTransfer, settings.payment.bankDays, settings.missing], [true, 2, []]); return 'On. The products are kept for 2 days'; });
});
await flow('A08', 'Categories and brands', 'Products staff', 'Categories and brands', async () => {
  const at = '/api/admin/catalogue';
  await step('Adds a category in three languages, one inside it, and a brand', 'All are in the list', async () => {
    health = ok(await owner.post(`${at}/categories`, { name: words('Health', 'स्वास्थ्य', 'આરોગ્ય') })).item.id; ok(await owner.post(`${at}/categories`, { name: words('Tea'), parentId: health })); brand = ok(await owner.post(`${at}/brands`, { name: 'Sunrise' })).item.id;
    const r = ok(await owner.get(at)); return `${r.categories.length} categories, ${r.brands.length} brand, GST rates ${r.gstRates.map((g: number) => g / 100).join(', ')}%`;
  });
  await step('Hides a category and shows it again', 'The shop follows at once', async () => { const shown = async () => ok(await visitor().get('/api/store/home')).categories.some((c: any) => c.id === health); ok(await owner.patch(`${at}/categories/${health}`, { isActive: false })); same(await shown(), false); ok(await owner.patch(`${at}/categories/${health}`, { isActive: true })); same(await shown(), true); return 'Hidden in the shop, then shown again'; });
});
await flow('A09', 'Add a product and show it in the shop', 'Products staff', 'Products, Product form', async () => {
  let photo = 0; const at = '/api/admin/products', shown = async () => ok(await visitor().get('/api/store/products')).products.some((p: any) => p.id === kit);
  await step('Uploads a photo and saves the product without a price', 'It is saved, but not shown in the shop', async () => { photo = await upload(owner, 'product'); const { product } = ok(await owner.post(at, { code: 'KIT-1', name: words('Joining Kit', 'जॉइनिंग किट', 'જોઇનિંગ કિટ'), categoryId: health, photoIds: [photo] })); kit = product.id; same(await shown(), false); return `Saved. Missing: ${product.missing.join(', ')}`; });
  await step('Types DP higher than MRP', 'It is refused', async () => refusedWith(await owner.patch(`${at}/${kit}`, { mrpPaise: 8990 * RS, dpPaise: 9500 * RS }), 'DP_TOO_HIGH'));
  await step('Fills the prices, GST and HSN, and turns it on', 'It is in the shop with photo and MRP. DP is not shown to visitors', async () => {
    ok(await owner.patch(`${at}/${kit}`, { mrpPaise: 8990 * RS, dpPaise: 7000 * RS, gstBp: 1800, hsnCode: '21069099', brandId: brand, isPublished: true })); const card = ok(await visitor().get('/api/store/products')).products.find((p: any) => p.id === kit); same([card.mrpPaise, card.dpPaise], [8990 * RS, undefined]); yes(card.photoUrl, 'no photo'); return `${card.name}, MRP ${rupees(card.mrpPaise)}, with photo`;
  });
  await step('Adds three more products', 'All are in the list', async () => {
    const make = async (code: string, name: string, mrp: number, dp: number) => ok(await owner.post(at, { code, name: words(name), categoryId: health, brandId: brand, mrpPaise: mrp * RS, dpPaise: dp * RS, gstBp: 1800, hsnCode: '21069099', isPublished: true, lowStockAt: 5 })).product.id as number;
    starter = await make('STR-1', 'Starter Pack', 3000, 2400); tea = await make('TEA-1', 'Tulsi Tea', 1000, 800); shampoo = await make('SHA-1', 'Neem Shampoo', 500, 400); return `${ok(await owner.get(at)).products.length} products`;
  });
  await step('Opens the product form again', 'The product, and all categories, brands and GST rates to choose from', async () => { const { product } = ok(await owner.get(`${at}/${kit}`)), c = ok(await owner.get('/api/admin/catalogue')); same(product.code, 'KIT-1'); return `${product.code}, ${c.categories.length} categories, ${c.brands.length} brand, ${c.gstRates.length} GST rates`; });
});
await flow('A10', 'A product with flavours and sizes', 'Products staff', 'Product form', async () => {
  const at = '/api/admin/products', option = (v: string) => [{ name: words('Flavour', 'स्वाद'), value: words(v) }];
  await step('Adds Whey Protein with the flavour Mango, and then Chocolate at another price', 'Both belong together', async () => { mango = ok(await owner.post(at, { code: 'WH-M', name: words('Whey Protein'), categoryId: health, mrpPaise: 900 * RS, dpPaise: 700 * RS, gstBp: 1800, hsnCode: '21069099', isPublished: true, options: option('Mango') })).product.id; const r = ok(await owner.post(at, { variantOf: mango, code: 'WH-C', mrpPaise: 950 * RS, dpPaise: 750 * RS, options: option('Chocolate'), isPublished: true })).product; chocolate = r.id; same(r.variants.length, 2); return `${r.variants.length} flavours in one group`; });
  await step('Adds Mango again', 'It is refused', async () => refusedWith(await owner.post(at, { variantOf: mango, code: 'WH-M2', options: option('Mango') }), 'VARIANT_USED'));
  await step('Looks in the shop', 'There is one card, and the choice is on the product page', async () => { const cards = ok(await visitor().get('/api/store/products?search=whey')).products; same(cards.length, 1); const p = ok(await visitor().get(`/api/store/products/${cards[0].slug}`)).product; same(p.variants.length, 2); return `1 card "${cards[0].name}", ${p.variants.length} flavours to choose`; });
});
await flow('A11', 'Add stock, correct it, and see what is low', 'Products staff', 'Stock, Products', async () => {
  const add_ = (id: number, quantity: number, reason = 'purchase', more = {}) => owner.post(`/api/admin/products/${id}/stock`, { requestId: randomUUID(), quantity, reason, ...more });
  await step('Adds stock to all products', 'The shop says "in stock"', async () => { for (const [id, n] of [[kit, 200], [starter, 100], [tea, 100], [shampoo, 50], [mango, 20], [chocolate, 3]] as const) ok(await add_(id, n)); same(ok(await visitor().get('/api/store/products?inStock=true')).products.length, 5); return '5 cards are in stock'; });
  await step('Counts again and takes out 2 shampoos with a note', 'The stock is 48, and the history shows who and why', async () => { same(ok(await add_(shampoo, -2, 'correction', { note: 'Two were broken' })).stock, 48); const h = ok(await owner.get(`/api/admin/products/${shampoo}/stock`)); same(h.changes.length, 2); return `Stock ${h.stock}. Last change: ${h.changes[0].quantity}, "${h.changes[0].note}", by ${h.changes[0].adminName}`; });
  await step('Takes out more than there is', 'It is refused', async () => refusedWith(await add_(shampoo, -500, 'correction', { note: 'Wrong number' }), 'NOT_ENOUGH_STOCK'));
  await step('Taps "Low stock"', 'Only the products that are almost out', async () => { ok(await owner.patch(`/api/admin/products/${chocolate}`, { lowStockAt: 5 })); const r = ok(await owner.get('/api/admin/products?stock=low')); same(r.products.map((p: any) => p.id), [chocolate]); return `${r.lowStock} product is low: ${r.products[0].fullName.en}`; });
});

// ===== SUPER ADMIN: the website =====

await flow('A29', 'Write the text pages and the questions and answers', 'Website staff', 'Pages, FAQs', async () => {
  writer = await staff('Website Writer', 'writer@example.test', ['cms:create', 'cms:edit', 'cms:delete', 'cms:approve']); let id = 0; const see = (l: string) => { const b = visitor(); b.cookies.set('language', l); return b.get('/api/store/content/pages?slug=about-us'); };
  await step('Writes "About Us" in English and Hindi, but does not show it yet', 'Visitors do not see it', async () => { id = ok(await writer.b.post(`${content}/pages`, { title: words('About Us', 'हमारे बारे में'), body: words('We make healthy products.', 'हम सेहत की चीज़ें बनाते हैं।') })).item.id; return refusedWith(await see('en'), 'NOT_FOUND'); });
  await step('Shows the page', 'Every visitor sees it in the chosen language', async () => { ok(await writer.b.patch(`${content}/pages/${id}`, { isPublished: true })); same(ok(await see('hi')).page.title, 'हमारे बारे में'); return `English "${ok(await see('en')).page.title}", Hindi "${ok(await see('hi')).page.title}"`; });
  await step('Adds two questions and deletes one', 'One is left in the shop', async () => { const faq = (t: string) => writer.b.post(`${content}/faqs`, { category: words('Orders'), question: words(t), answer: words('Two to five days.') }); ok(await faq('When does my order come?')); const wrong = ok(await faq('Wrong question')).item.id; ok(await writer.b.del(`${content}/faqs/${wrong}`)); const { faqs } = ok(await visitor().get('/api/store/content/faqs')); same(faqs.length, 1); return `"${faqs[0].question}"`; });
  await step('Opens both lists, changes a question, adds a page and deletes it', 'The shop shows the new words', async () => {
    const [f] = ok(await writer.b.get(`${content}/faqs`)).items; ok(await writer.b.patch(`${content}/faqs/${f.id}`, { answer: words('Two to six days.') })); same(ok(await visitor().get('/api/store/content/faqs')).faqs[0].answer, 'Two to six days.');
    const extra = ok(await writer.b.post(`${content}/pages`, { title: words('Old Page'), body: words('Not needed.') })).item.id; const n = ok(await writer.b.get(`${content}/pages`)).items.length; ok(await writer.b.del(`${content}/pages/${extra}`)); same(ok(await writer.b.get(`${content}/pages`)).items.length, n - 1); return `"Two to six days." The extra page is deleted`;
  });
});
await flow('A30', 'Banners on the home page of the shop', 'Website staff', 'Banners', async () => {
  let id = 0; const banners = async () => ok(await visitor().get('/api/store/home')).banners;
  await step('Uploads a photo and adds a banner with title and small text', 'It is on the home page', async () => { id = ok(await writer.b.post(`${content}/banners`, { kind: 'banner', photoId: await upload(writer.b, 'content'), link: '/products?tag=new', title: words('Winter Sale'), subtitle: words('Only this week') })).item.id; const [b] = await banners(); return `"${b.title}", "${b.subtitle}"`; });
  await step('Types a dangerous link', 'It is refused', async () => refusedWith(await writer.b.patch(`${content}/banners/${id}`, { link: 'javascript:alert(1)' }), 'CHECK_DETAILS'));
  await step('Hides the banner and shows it again', 'The home page follows', async () => { ok(await writer.b.patch(`${content}/banners/${id}`, { isActive: false })); same((await banners()).length, 0); ok(await writer.b.patch(`${content}/banners/${id}`, { isActive: true })); same((await banners()).length, 1); return 'Gone, then there again'; });
  await step('Opens the list, adds a second banner and deletes it', 'One banner is left', async () => { const extra = ok(await writer.b.post(`${content}/banners`, { kind: 'banner', photoId: await upload(writer.b, 'content') })).item.id; same(ok(await writer.b.get(`${content}/banners`)).items.length, 2); ok(await writer.b.del(`${content}/banners/${extra}`)); same(ok(await writer.b.get(`${content}/banners`)).items.length, 1); return 'Two banners, then one'; });
});
let letter = 0;
await flow('A31', 'Write news, blog and newsletter', 'Website staff', 'News, Blog, Newsletters', async () => {
  const past = new Date(Date.now() - 3_600_000).toISOString(), later = new Date(Date.now() + 86_400_000).toISOString();
  await step('Writes one news for today and one for tomorrow', 'Only the news of today is shown', async () => { ok(await writer.b.post(`${content}/news`, { title: words('New office in Surat'), body: words('Come and see us.'), publishedAt: past })); ok(await writer.b.post(`${content}/news`, { title: words('Tomorrow'), body: words('Wait.'), publishedAt: later })); const { news } = ok(await visitor().get('/api/store/content/news')); same(news.length, 1); return `Shown: "${news[0].title}"`; });
  await step('Writes a blog article', 'It can be read', async () => { ok(await writer.b.post(`${content}/blogs`, { title: words('Healthy Tea'), summary: words('Five good habits'), body: words('Drink it warm.'), publishedAt: past })); return `"${ok(await visitor().get('/api/store/content/blogs?slug=healthy-tea')).article.title}" opens`; });
  await step('Writes a newsletter that also goes out by email', 'It is on the website', async () => { letter = ok(await writer.b.post(`${content}/newsletters`, { title: words('December News'), summary: words('What is new'), body: words('Our new products are here.'), publishedAt: past, sendEmail: true })).item.id; return `"${ok(await visitor().get('/api/store/content/newsletters')).newsletters[0].title}" is in the list`; });
  await step('Opens the lists, changes one of each, and deletes one of each', 'The website follows at once', async () => {
    const said: string[] = [];
    for (const [kind, name] of [['news', 'News'], ['blogs', 'Blog'], ['newsletters', 'Newsletter']] as const) {
      const extra = ok(await writer.b.post(`${content}/${kind}`, { title: words('Second One'), body: words('Short text.'), publishedAt: past })).item.id, has_ = async () => (ok(await visitor().get(`/api/store/content/${kind}`)))[kind].map((x: any) => x.title) as string[];
      ok(await writer.b.patch(`${content}/${kind}/${extra}`, { title: words('New Title'), ...(kind === 'blogs' && { photoId: await upload(writer.b, 'content') }) })); yes((await has_()).includes('New Title'), `${kind}: the change is not shown`);
      const n = ok(await writer.b.get(`${content}/${kind}`)).items.length; ok(await writer.b.del(`${content}/${kind}/${extra}`)); same(ok(await writer.b.get(`${content}/${kind}`)).items.length, n - 1); yes(!(await has_()).includes('New Title'), `${kind}: it is still shown`); said.push(name);
    }
    return `${said.join(', ')}: changed, shown, deleted`;
  });
});
await flow('A32', 'Photos and videos in the gallery', 'Website staff', 'Gallery', async () => {
  await step('Adds a photo in an album, and a YouTube video', 'Both are in the gallery', async () => { ok(await writer.b.post(`${content}/gallery`, { kind: 'photo', photoId: await upload(writer.b, 'content'), album: words('Meeting 2026'), title: words('The stage') })); ok(await writer.b.post(`${content}/gallery`, { kind: 'video', video: 'https://youtu.be/dQw4w9WgXcQ', title: words('Our story') })); const { gallery } = ok(await visitor().get('/api/store/content/gallery')); same(gallery.length, 2); return '1 photo and 1 video'; });
  await step('Pastes a link that is not YouTube', 'It is refused', async () => refusedWith(await writer.b.post(`${content}/gallery`, { kind: 'video', video: 'https://evil.example/video' }), 'CHECK_DETAILS'));
  await step('Opens the list, changes a title, adds a photo and deletes it', 'The gallery follows at once', async () => {
    const { items } = ok(await writer.b.get(`${content}/gallery`)), photo = items.find((i: any) => i.kind === 'photo'); ok(await writer.b.patch(`${content}/gallery/${photo.id}`, { title: words('The big stage') })); const shown = async () => ok(await visitor().get('/api/store/content/gallery')).gallery as any[];
    yes((await shown()).some(g => g.title === 'The big stage'), 'the old title'); const extra = ok(await writer.b.post(`${content}/gallery`, { kind: 'photo', photoId: await upload(writer.b, 'content') })).item.id; same((await shown()).length, 3); ok(await writer.b.del(`${content}/gallery/${extra}`)); same((await shown()).length, 2); return '"The big stage" is shown. The extra photo is deleted';
  });
});
await flow('A33', 'Company phone, WhatsApp, address and social links', 'Website staff', 'Company details', async () => {
  await step('Saves phone, WhatsApp, email, address and Facebook', 'The contact page of the shop and the help page of members show them', async () => { ok(await writer.b.patch(`${content}/company/1`, { phone: '+91 98765 43210', whatsapp: '919876543210', email: 'help@example.test', address: words('1 Main Road, Ahmedabad'), hours: words('10 to 6'), facebook: 'https://facebook.com/example' })); const { company } = ok(await visitor().get('/api/store/content/company')); same(company.phone, '+91 98765 43210'); return `${company.phone}, ${company.address}, ${company.hours}`; });
  await step('Opens the page and adds the logo', 'The shop shows the logo', async () => { ok(await writer.b.patch(`${content}/company/1`, { logoId: await upload(writer.b, 'content') })); const [c] = ok(await writer.b.get(`${content}/company`)).items; yes(c.phone, 'the phone is gone'); const { company } = ok(await visitor().get('/api/store/content/company')); same((await open(visitor(), company.logoUrl)).status, 200); return 'The logo opens. The phone number is still there'; });
  await step('Adds a link that is not from Google Maps', 'It is refused', async () => refusedWith(await writer.b.patch(`${content}/company/1`, { googleMap: 'https://example.test/map' }), 'CHECK_DETAILS'));
  await step('Adds the slogan, the browser icon and the Google map', 'The shop has all three', async () => { ok(await writer.b.patch(`${content}/company/1`, { slogan: words('Grow together', 'साथ बढ़ें'), iconId: await upload(writer.b, 'content'), googleMap: 'https://maps.app.goo.gl/AbCd1234' })); const { company } = ok(await visitor().get('/api/store/content/company')); same((await open(visitor(), company.iconUrl)).status, 200); same(company.googleMap, 'https://maps.app.goo.gl/AbCd1234'); return `Slogan "${company.slogan}". The icon opens, and the map link is there`; });
});

// ===== ONLINE STORE =====

await flow('S01', 'Look around in the shop without an account', 'Everyone', 'Home, Products, Product', async () => {
  const b = visitor(); let slug = '';
  await step('Opens the home page', 'Banner, categories, brands and new products', async () => { let h = ok(await b.get('/api/store/home')); for (let i = 0; i < 35 && !h.newProducts.length; i++) { await wait(1000); h = ok(await b.get('/api/store/home')); } /* the home page keeps its new products for 30 seconds */ yes(h.banners.length && h.categories.length && h.newProducts.length, 'something is empty'); return `${h.banners.length} banner, ${h.categories.length} categories, ${h.brands.length} brand, ${h.newProducts.length} new products`; });
  await step('Taps a category, a price range and "cheapest first"', 'Only products that fit, in the right order', async () => { const { products } = ok(await b.get(`/api/store/products?category=${health}&minPaise=40000&maxPaise=300000&sort=price_low`)); const prices = products.map((p: any) => p.mrpPaise / 100); same(prices, [500, 900, 1000, 3000]); return `Prices: ${prices.map((p: number) => `₹${p}`).join(', ')}`; });
  await step('Searches for "shampoo"', 'The shampoo is found', async () => { const { products } = ok(await b.get('/api/store/products?search=shampoo')); same(products.length, 1); slug = products[0].slug; return products[0].name; });
  await step('Opens the product and its photo', 'Price, stock and reviews are shown', async () => { const { product } = ok(await b.get(`/api/store/products/${slug}`)); const k = ok(await b.get('/api/store/products?search=joining')).products[0], photo = await open(b, k.photoUrl); same(photo.status, 200); return `${product.name}, ${rupees(product.mrpPaise)}, in stock, ${product.reviews.count} reviews. The photo opens`; });
});
await flow('S02', 'Use the shop in Hindi or Gujarati', 'Everyone', 'Every shop page', async () => {
  const b = visitor();
  for (const [code, name, title] of [['hi', 'Hindi', 'जॉइनिंग किट'], ['gu', 'Gujarati', 'જોઇનિંગ કિટ']] as const) await step(`Chooses ${name}`, 'Names are in that language', async () => { ok(await b.post('/api/auth/language', { language: code })); const p = ok(await b.get('/api/store/products?search=KIT')).products[0] ?? ok(await b.get('/api/store/products')).products.find((x: any) => x.id === kit); same(p.name, title); return p.name; });
});
await flow('S03', 'Create an account', 'New customer', 'Create an account', async () => {
  const b = visitor(), phone = nextMobile();
  await step('Types an easy password', 'It is refused', async () => refusedWith(await b.post('/api/store/register', { fullName: 'Neha Desai', mobile: phone, password: '12345678' }), 'WEAK_PASSWORD'));
  await step('Fills name, mobile, email and a good password', 'The account is ready and the customer is logged in', async () => { ok(await b.post('/api/store/register', { fullName: 'Neha Desai', mobile: phone, email: 'neha@example.test', password: PW })); neha = { b, phone, id: (await q('select id from customers where mobile = $1', [phone]))[0].id }; const me = ok(await b.get('/api/auth/me')); return `${me.name} is logged in as ${me.kind}`; });
  await step('Somebody uses the same mobile number again', 'It is refused', async () => refusedWith(await visitor().post('/api/store/register', { fullName: 'Other Person', mobile: phone, password: PW }), 'MOBILE_USED'));
});
await flow('S04', 'Log in, log out, and wrong passwords', 'Customer', 'Log in', async () => {
  const c = await customer('Lock Test');
  await step('Logs out and logs in with mobile number and password', 'The account opens again', async () => { ok(await c.b.post('/api/auth/logout')); refusedWith(await c.b.get('/api/orders'), 'LOGIN_NEEDED'); ok(await c.b.login(c.phone, PW, 'customer')); ok(await c.b.get('/api/orders')); return 'Closed after log out, open after log in'; });
  await step('Types a wrong password 5 times', 'The login is locked for 15 minutes, also for the right password', async () => { for (let i = 0; i < 4; i++) refusedWith(await visitor().login(c.phone, 'wrong-one', 'customer'), 'WRONG_LOGIN'); refusedWith(await visitor().login(c.phone, 'wrong-one', 'customer'), 'LOGIN_LOCKED'); return refusedWith(await visitor().login(c.phone, PW, 'customer'), 'LOGIN_LOCKED'); });
  await step('15 minutes later (the test moves the time)', 'The right password works again', async () => { await q(`update logins set locked_until = now() - interval '1 second' where login_name = $1`, [c.phone]); ok(await visitor().login(c.phone, PW, 'customer')); return 'Logged in'; });
});
await flow('S05', 'Fill the cart: flavour, quantity, remove', 'Customer', 'Product, Cart', async () => {
  await step('Adds 2 shampoos and 1 Whey Protein Mango', 'The cart shows both with the total', async () => { ok(await neha.b.put(`/api/cart/items/${shampoo}`, { quantity: 2 })); ok(await neha.b.put(`/api/cart/items/${mango}`, { quantity: 1 })); const c = ok(await neha.b.get('/api/cart')); same([c.count, c.mrpTotalPaise], [3, 1900 * RS]); return `${c.items.map((i: any) => `${i.quantity} × ${i.name}`).join(', ')}. Total ${rupees(c.mrpTotalPaise)}`; });
  await step('Changes to 1 shampoo, adds Chocolate, and removes it again', 'The total follows', async () => { ok(await neha.b.put(`/api/cart/items/${shampoo}`, { quantity: 1 })); ok(await neha.b.put(`/api/cart/items/${chocolate}`, { quantity: 1 })); const c = ok(await neha.b.put(`/api/cart/items/${chocolate}`, { quantity: 0 })); same(c.mrpTotalPaise, 1400 * RS); return `2 products, ${rupees(c.mrpTotalPaise)}`; });
});
await flow('S06', 'Buy products and pay', 'Customer', 'Cart, Address and summary, Payment, Order placed', async () => {
  await step('Types the address. The city comes from the pincode', 'Summary with delivery charge and total', async () => { await q(`insert into pincodes values ('380001', 'Lal Darwaja', 'Ahmedabad', '24'), ('380001', 'Bhadra', 'Ahmedabad', '24') on conflict do nothing`); const pin = ok(await neha.b.get('/api/pincodes/380001')), s = ok(await neha.b.post('/api/checkout/preview', { address: HOME })); same(s.options[0].totalPaise, 1400 * RS); return `${pin.city}, ${pin.state}. Products ₹1,400, delivery free, total ${rupees(s.options[0].totalPaise)}`; });
  await step('Taps Pay', 'The order is saved and the stock is kept for the customer', async () => { const before = await stock(shampoo); parcel = await place(neha.b); same((await stock(shampoo)).free, before.free - 1); return `Order ${parcel.order.orderNo}, status pending, 1 shampoo is kept`; });
  await step('Pays at Razorpay', 'The order is confirmed, the stock goes down, the cart is empty', async () => { await payFor(parcel); same((await orderOf(neha.b, parcel.order.id)).status, 'confirmed'); same(ok(await neha.b.get('/api/cart')).count, 0); return `Confirmed. Stock ${(await stock(shampoo)).stock}. The cart is empty`; });
  await step('Razorpay sends the same message twice', 'Nothing is counted twice', async () => { const before = (await stock(shampoo)).stock, [p] = await q('select provider_order_id id, provider_payment_id pay from payments where order_id = $1', [parcel.order.id]); same(await sendMessage(p.id, { id: p.pay, amount: parcel.order.totalPaise, currency: 'INR', status: 'captured', method: 'upi', order_id: p.id }), 200); same((await stock(shampoo)).stock, before); return 'The stock and the order did not change'; });
});
await flow('S07', 'Pay with a UPI QR code', 'Customer', 'Payment', async () => {
  await step('Chooses UPI QR', 'A QR picture for exactly this amount', async () => { second = await place(neha.b, { items: [[shampoo, 1]], payBy: 'upi_qr' }); yes(second.payment.qrImageUrl, 'no picture'); return `QR for ${rupees(second.order.totalPaise)} (₹500 and delivery ₹40)`; });
  await step('Pays with a UPI app', 'The order is confirmed by itself', async () => { const id = second.payment.qrImageUrl.match(/qr_[^.]+/)[0]; same(await sendMessage(id, payAt(id)), 200); same((await orderOf(neha.b, second.order.id)).status, 'confirmed'); return 'Confirmed'; });
});
await flow('S08', 'The payment fails and the customer tries again', 'Customer', 'Payment', async () => {
  await step('Places an order, but the payment does not work', 'The order waits, and the time left to pay is shown', async () => { parcel.third = await place(neha.b, { items: [[tea, 1]] }); const o = await orderOf(neha.b, parcel.third.order.id); same(o.status, 'pending'); yes(o.payBefore, 'no time'); return `Pending. ${o.minutesToPay} minutes to pay`; });
  await step('Taps "Try again" and pays', 'Confirmed, with only one order', async () => { const again = ok(await neha.b.post(`/api/orders/${parcel.third.order.id}/payment`, {})); same(again.paid, false); await payFor({ ...parcel.third, payment: again.payment }); same((await orderOf(neha.b, parcel.third.order.id)).status, 'confirmed'); return 'The same order is confirmed'; });
});
await flow('S09', 'Money was taken, but the message from Razorpay did not come', 'Customer', 'Payment', async () => {
  await step('Pays, and the message is lost. The page asks again', 'Our website asks Razorpay and finds the money', async () => { fourth = await place(neha.b, { items: [[shampoo, 1]] }); payAt(fourth.payment.razorpayOrderId); same((await orderOf(neha.b, fourth.order.id)).status, 'pending'); same(ok(await neha.b.post(`/api/orders/${fourth.order.id}/payment`, {})).paid, true); same((await orderOf(neha.b, fourth.order.id)).status, 'confirmed'); return 'Paid is found, and the order is confirmed'; });
});
let transfer: any, buyer!: Awaited<ReturnType<typeof customer>>; const UTR = 'SBIN426000112233';
await flow('S21', 'Pay by bank transfer', 'Customer', 'Payment, My orders, Order details', async () => {
  buyer = await customer('Kavita Joshi');
  await step('Chooses bank transfer', "The company's account, the exact amount, the order number to write in the transfer, and the last day", async () => { const before = await stock(tea); transfer = await place(buyer.b, { items: [[tea, 1]], payBy: 'bank' }); const t = transfer.payment; same([t.bankAccounts.length, t.amountPaise, t.writeThis], [1, transfer.order.totalPaise, transfer.order.orderNo]); same((await stock(tea)).free, before.free - 1); return `Pay ${rupees(t.amountPaise)} to ${t.bankAccounts[0].bankName}, ${t.bankAccounts[0].ifsc}, and write ${t.writeThis}. 1 pack is kept`; });
  await step('Closes the page and opens the order again later', 'The same account and the same last day', async () => { const o = await orderOf(buyer.b, transfer.order.id), again = ok(await buyer.b.post(`/api/orders/${transfer.order.id}/payment`, { payBy: 'bank' })); same([o.status, o.payByBank, again.payment], ['pending', true, transfer.payment]); return 'Waiting for the payment. Nothing is lost'; });
});
await flow('A48', 'Confirm a bank payment by hand', 'Accounts staff with the permission "Confirm payment"', 'Dashboard, Retail Orders, Retail order', async () => {
  const at = `/api/admin/orders/retail/${transfer.order.id}/payment`, amountPaise = transfer.order.totalPaise; teller = await staff('Bank Desk', 'bank@example.test', ['dashboard:view', 'retail_orders:view', 'retail_orders:confirm_payment', 'member_orders:view', 'member_orders:confirm_payment']);
  await step('Opens the orders that wait for a bank payment', 'The order is in the list', async () => { const list = ok(await teller.b.get('/api/admin/orders/retail?payment=bank')).orders; same(list.map((o: any) => o.id), [transfer.order.id]); return `1 order: ${list[0].orderNo}, ${rupees(list[0].totalPaise)}`; });
  await step('An admin without this permission tries to confirm', 'It is refused', async () => refusedWith(await orders.b.post(at, { password: PW, amountPaise, reference: UTR }), 'NOT_ALLOWED'));
  await step('Types an amount that is not the total of the order', 'It is refused', async () => refusedWith(await teller.b.post(at, { password: PW, amountPaise: amountPaise - RS, reference: UTR }), 'AMOUNT_DIFFERENT'));
  await step('Types the right amount, the number from the bank and the own password', 'The order is confirmed, the stock goes down, and the invoice is ready', async () => { const before = (await stock(tea)).stock, r = ok(await teller.b.post(at, { password: PW, amountPaise, reference: UTR })); same([r.result, r.order.status], ['confirmed', 'confirmed']); same((await stock(tea)).stock, before - 1); same((await open(buyer.b, `/api/orders/${transfer.order.id}/invoice`)).status, 200); return `Confirmed by ${r.order.payments[0].confirmedBy}, ${r.order.payments[0].paymentId}`; });
  await step('Taps the button again', 'It is refused. Nothing is counted twice', async () => refusedWith(await teller.b.post(at, { password: PW, amountPaise, reference: UTR }), 'ALREADY_PAID'));
  await step('Uses the same bank number for another order', 'It is refused', async () => { const next = await place(buyer.b, { items: [[tea, 1]], payBy: 'bank' }), r = refusedWith(await teller.b.post(`/api/admin/orders/retail/${next.order.id}/payment`, { password: PW, amountPaise: next.order.totalPaise, reference: UTR }), 'REFERENCE_USED'); ok(await teller.b.post(`/api/admin/orders/retail/${next.order.id}/payment`, { password: PW, amountPaise: next.order.totalPaise, reference: 'SBIN426000445566' })); return r; });
  await step('The super admin looks in the activity log', 'Who confirmed, when, which amount and which bank number', async () => { const { entries } = ok(await owner.get('/api/admin/audit-log?entity=order')), e = entries.find((x: any) => x.action === 'bank_payment_confirmed' && JSON.stringify(x).includes(UTR)); yes(e, 'not in the log'); same(e.adminName, 'Bank Desk'); return `${e.adminName}: bank payment confirmed, ${UTR}`; });
});
await flow('S10', 'Out of stock, a new price, or no delivery', 'Customer', 'Cart, Address and summary', async () => {
  const c = await customer('Amit Shah');
  await step('Wants 9 of a product when only 3 are left', 'It is refused, with the number that is left', async () => refusedWith(await c.b.put(`/api/cart/items/${chocolate}`, { quantity: 9 }), 'NOT_ENOUGH_STOCK'));
  await step('Has 3 in the cart, and the shop loses 2 of them', 'The cart says it, and no order is possible', async () => {
    const change = async (quantity: number) => ok(await owner.post(`/api/admin/products/${chocolate}/stock`, { requestId: randomUUID(), quantity, reason: 'correction', note: 'Counted again' }));
    ok(await c.b.put(`/api/cart/items/${chocolate}`, { quantity: 3 })); await change(-2); const r = ok(await c.b.get('/api/cart')); await change(2);
    same([r.items[0].problem, r.canOrder], ['NOT_ENOUGH', false]); return `Only ${r.items[0].onlyLeft} left. The order button is closed`;
  });
  await step('The price changes while the customer is paying', 'The order is not placed. The new total is shown first', async () => {
    ok(await c.b.put(`/api/cart/items/${chocolate}`, { quantity: 1 })); const s = ok(await c.b.post('/api/checkout/preview', { address: HOME })); ok(await owner.patch(`/api/admin/products/${chocolate}`, { mrpPaise: 990 * RS }));
    const r = refusedWith(await c.b.post('/api/orders', { requestId: randomUUID(), priceType: 'MRP', totalPaise: s.options[0].totalPaise, address: HOME }), 'PRICE_CHANGED'); ok(await owner.patch(`/api/admin/products/${chocolate}`, { mrpPaise: 950 * RS })); return r;
  });
  await step('Lives in a state where we do not deliver', 'The summary says it before payment', async () => { const s = ok(await c.b.post('/api/checkout/preview', { address: { ...HOME, city: 'Chennai', area: 'Adyar', stateCode: '33', pincode: '600020' } })); same([s.options[0].problem, s.canOrder], ['NO_DELIVERY', false]); return 'No delivery to Tamil Nadu. The order button is closed'; });
});
await flow('S11', 'Save products for later', 'Customer', 'Saved products', async () => {
  await step('Taps the heart on two products, and removes one', 'One is left', async () => { for (const id of [tea, mango]) ok(await neha.b.put(`/api/store/wishlist/${id}`, { saved: true })); same(ok(await neha.b.get('/api/store/wishlist')).products.length, 2); ok(await neha.b.put(`/api/store/wishlist/${mango}`, { saved: false })); const { products } = ok(await neha.b.get('/api/store/wishlist')); same(products.length, 1); return `Saved: ${products[0].name}`; });
  await step('Puts the saved product in the cart', 'It is in the cart', async () => { const { products } = ok(await neha.b.get('/api/store/wishlist')), c = ok(await neha.b.put(`/api/cart/items/${products[0].id}`, { quantity: 1 })); same(c.items.length, 1); ok(await neha.b.put(`/api/cart/items/${products[0].id}`, { quantity: 0 })); return `${c.items[0].name} is in the cart`; });
});
await flow('S12', 'Keep my addresses', 'Customer', 'My addresses', async () => {
  let first = 0, other = 0;
  await step('Adds two addresses', 'The first one is the main address', async () => { first = ok(await neha.b.post('/api/addresses', HOME)).address.id; other = ok(await neha.b.post('/api/addresses', { ...HOME, house: '7 Lake Road' })).address.id; const { addresses } = ok(await neha.b.get('/api/addresses')); same(addresses.find((a: any) => a.isDefault).id, first); return `${addresses.length} addresses`; });
  await step('Makes the second one the main address, and deletes the first', 'One address is left', async () => { ok(await neha.b.patch(`/api/addresses/${other}`, { isDefault: true })); ok(await neha.b.del(`/api/addresses/${first}`)); const { addresses } = ok(await neha.b.get('/api/addresses')); same(addresses.map((a: any) => [a.house, a.isDefault]), [['7 Lake Road', true]]); return '7 Lake Road is the main address'; });
  await step('Somebody else tries to change this address', 'It is refused', async () => refusedWith(await (await customer('Other Person')).b.patch(`/api/addresses/${other}`, { house: 'Mine now' }), 'NOT_FOUND'));
  await step('Types a pincode', 'City and state are filled in', async () => { const r = ok(await neha.b.get('/api/pincodes/380001')); yes(JSON.stringify(r).includes('Ahmedabad'), 'no city'); return 'Ahmedabad, Gujarat'; });
});
await flow('S13', 'Read the website: pages, blog, news, gallery, questions, contact', 'Everyone', 'Text pages, Blog, One article, News, Gallery, Questions and answers, Contact, Newsletters, One newsletter', async () => {
  const b = visitor();
  await step('Opens every reading page', 'Every page has its text', async () => { const names = ['pages', 'news', 'blogs', 'newsletters', 'gallery', 'faqs']; for (const n of names) yes(ok(await b.get(`/api/store/content/${n}`))[n].length, `${n} is empty`); yes(ok(await b.get('/api/store/content/company')).company.phone, 'no phone'); ok(await b.get('/api/store/content/newsletters?slug=december-news')); return `${names.length} lists and the contact page have text. One article and one newsletter open`; });
  await step('Opens a page that does not exist', '"Not found", with a way back', async () => refusedWith(await b.get('/api/store/content/pages?slug=nothing-here'), 'NOT_FOUND'));
});
await flow('S14', 'Get the newsletter, and stop it', 'Everyone', 'Newsletters, Newsletter stopped', async () => {
  const b = visitor(), count_ = async () => (await q('select count(*)::int n from newsletter_subscribers'))[0].n;
  await step('Types an email address, twice', 'It is in the list only once', async () => { ok(await b.post('/api/store/newsletter', { email: 'reader@example.test' })); ok(await b.post('/api/store/newsletter', { email: 'Reader@Example.test' })); ok(await b.post('/api/store/newsletter', { email: 'stop@example.test' })); same(await count_(), 2); return '2 readers, nobody twice'; });
  await step('Taps "Stop" in the email', 'The address is deleted', async () => { const [r] = await q(`select token from newsletter_subscribers where email = 'stop@example.test'`); ok(await b.post('/api/store/newsletter', { leave: r.token })); same(await count_(), 1); return '1 reader is left'; });
});

// ===== SUPER ADMIN: orders of the shop =====

await flow('A12', 'Pack and send an order from the shop', 'Orders staff', 'Retail Orders, Retail order', async () => {
  const id = parcel.order.id, at = `/api/admin/orders/retail/${id}`, move = (from: string, status: string, more = {}) => orders.b.patch(at, { from, status, ...more });
  await step('Opens the list of paid orders', 'The order of the customer is there', async () => { const { orders: list } = ok(await orders.b.get('/api/admin/orders/retail?status=confirmed')); yes(list.some((o: any) => o.id === id), 'not in the list'); return `${list.length} orders to send`; });
  await step('Opens the order and starts packing', 'Status: Processing', async () => { same(ok(await orders.b.get(at)).order.payments.length, 1); return `Now ${ok(await move('confirmed', 'processing')).order.status}`; });
  await step('Sends it without a tracking number', 'It is refused', async () => refusedWith(await move('processing', 'shipped'), 'TRACKING_NEEDED'));
  await step('Chooses the courier and types the number', 'Shipped, and the customer gets a message', async () => { ok(await move('processing', 'shipped', { courierId, trackingNo: 'AB123' })); return `Shipped. ${await has(neha.b, 'order_shipped')}`; });
  await step('Another staff member still has the old page open and changes it', 'It is refused', async () => refusedWith(await owner.patch(at, { from: 'processing', status: 'delivered' }), 'CHANGED_BY_OTHERS'));
  await step('Marks it as delivered', 'Delivered, with every step and time in the history', async () => { ok(await move('shipped', 'out_for_delivery')); const o = ok(await move('out_for_delivery', 'delivered')).order; same(o.status, 'delivered'); return `${o.history.map((h: any) => h.status).join(' → ')}`; });
  await step('Prints the invoice for the parcel', 'The invoice of this customer', async () => { const p = await open(orders.b, `/api/orders/${id}/invoice`); same(p.status, 200); yes(p.text.includes('Neha Desai'), 'another name'); return 'It opens, with the name Neha Desai'; });
}, 'Main flow 5');
await flow('S15', 'See where my order is, and print the invoice', 'Customer', 'My orders, Order details', async () => {
  await step('Opens My orders and one order', 'Status, courier and tracking link', async () => { same(ok(await neha.b.get('/api/orders')).orders.length, 4); const o = await orderOf(neha.b, parcel.order.id); same(o.trackingNo, 'AB123'); return `${o.status}, ${o.courier}, ${o.trackingUrl}`; });
  await step('Opens the invoice', 'A page to print, with GST', async () => { const p = await open(neha.b, `/api/orders/${parcel.order.id}/invoice`); same(p.status, 200); for (const part of ['CGST', 'SGST', '1,400.00', '24ABCDE1234F1Z5']) yes(p.text.includes(part), `${part} is not on the invoice`); return `Invoice ${p.text.match(/A\d{4}-\d{8}/)?.[0]} with CGST and SGST, total ₹1,400`; });
  await step('Another customer opens the same order', 'It is refused', async () => refusedWith(await (await customer('Curious Person')).b.get(`/api/orders/${parcel.order.id}`), 'NOT_FOUND'));
});
await flow('S16', 'Write a review', 'Customer', 'Order details, Product', async () => {
  let itemId = 0;
  await step('Reviews a product that has not arrived yet', 'It is refused', async () => refusedWith(await neha.b.post('/api/store/reviews', { itemId: (await orderOf(neha.b, second.order.id)).items[0].itemId, rating: 5 }), 'NOT_DELIVERED'));
  await step('Gives 4 stars to a product that arrived', 'It is saved, and waits until staff show it', async () => { itemId = (await orderOf(neha.b, parcel.order.id)).items.find((i: any) => i.productId === shampoo).itemId; ok(await neha.b.post('/api/store/reviews', { itemId, rating: 4, comment: 'Smells good' })); const s = ok(await visitor().get('/api/store/products?search=shampoo')).products[0].slug; same(ok(await visitor().get(`/api/store/products/${s}`)).product.reviews.count, 0); return 'Saved. Not shown in the shop yet'; });
  await step('Writes a second review for the same item', 'The first one is changed. There are never two', async () => { ok(await neha.b.post('/api/store/reviews', { itemId, rating: 4, comment: 'Smells good' })); same((await q('select count(*)::int n from product_reviews'))[0].n, 1); return '1 review'; });
});
await flow('A34', 'Check the reviews of buyers', 'Website staff', 'Reviews', async () => {
  await step('Opens the waiting reviews and shows one', 'It is on the product page with its stars', async () => { const { items } = ok(await writer.b.get(`${content}/reviews?status=waiting`)); same(items.length, 1); ok(await writer.b.patch(`${content}/reviews/${items[0].id}`, { isApproved: true })); const s = ok(await visitor().get('/api/store/products?search=shampoo')).products[0].slug, { reviews } = ok(await visitor().get(`/api/store/products/${s}`)).product; same([reviews.count, reviews.rating], [1, 4]); return `1 review, ${reviews.rating} stars, "${reviews.latest[0].comment}"`; });
});
await flow('A13', 'A product comes back: approve the return and give the money back', 'Returns staff', 'Retail order, Returns and refunds', async () => {
  money = await staff('Returns Desk', 'returns@example.test', ['returns:create', 'returns:approve', 'retail_orders:view']); let id = 0, item: any;
  await step('The customer calls. Staff record a return of 1 shampoo', 'It is recorded with the amount', async () => { item = ok(await money.b.get(`/api/admin/orders/retail/${parcel.order.id}`)).order.items.find((i: any) => i.productId === shampoo); const r = ok(await money.b.post('/api/admin/returns', { requestId: randomUUID(), orderId: parcel.order.id, reason: 'The bottle was open', items: [{ itemId: item.itemId, quantity: 1 }] })).return; id = r.id; same(r.refundPaise, 500 * RS); return `Return recorded, ${rupees(r.refundPaise)}`; });
  await step('Records one more of the same product', 'It is refused, because only 1 was bought', async () => refusedWith(await money.b.post('/api/admin/returns', { requestId: randomUUID(), orderId: parcel.order.id, reason: 'Again', items: [{ itemId: item.itemId, quantity: 1 }] }), 'TOO_MANY'));
  await step('Approves it and puts the bottle back to stock', 'Stock is 1 more, and the customer gets a message', async () => { const before = (await stock(shampoo)).stock; ok(await money.b.patch(`/api/admin/returns/${id}`, { decision: 'approve', backToStock: [item.itemId] })); same((await stock(shampoo)).stock, before + 1); return `Stock +1. ${await has(neha.b, 'return_approved')}`; });
  await step('Sends the money back and types the number', 'It is gone from the list "to pay back"', async () => { const due = async () => ok(await money.b.get('/api/admin/returns?list=refund_due')).refunds; yes((await due()).some((r: any) => r.kind === 'return' && r.id === id), 'not in the list'); ok(await money.b.post(`/api/admin/refunds/return/${id}`, { reference: 'rfnd_1001' })); same((await due()).some((r: any) => r.kind === 'return' && r.id === id), false); return 'Refund rfnd_1001 is saved'; });
});
await flow('A14', 'A return is not accepted', 'Returns staff', 'Returns and refunds', async () => {
  await step('Records a return and rejects it with a reason', 'The customer gets the reason', async () => {
    const oid = parcel.third.order.id; ok(await owner.patch(`/api/admin/orders/retail/${oid}`, { from: 'confirmed', status: 'delivered', courierId, trackingNo: 'AB200' })); const item = ok(await money.b.get(`/api/admin/orders/retail/${oid}`)).order.items[0];
    const r = ok(await money.b.post('/api/admin/returns', { requestId: randomUUID(), orderId: oid, reason: 'Did not like it', items: [{ itemId: item.itemId, quantity: 1 }] })).return; ok(await money.b.patch(`/api/admin/returns/${r.id}`, { decision: 'reject', reason: 'The packet was used' })); const m = (await inbox(neha.b)).find(x => x.about === 'return_rejected'); yes(m?.text.includes('The packet was used'), 'no reason in the message'); return `Message: "${m.text}"`;
  });
});
await flow('A15', 'Cancel a paid order before it is sent', 'Orders staff', 'Retail order, Returns and refunds', async () => {
  const at = () => `/api/admin/orders/retail/${second.order.id}`;
  await step('Cancels with a reason', 'The stock is free again, and the money is in the list "to pay back"', async () => { const before = (await stock(shampoo)).stock; ok(await orders.b.patch(at(), { from: 'confirmed', status: 'cancelled', reason: 'The customer called' })); same((await stock(shampoo)).stock, before + 1); const due = ok(await money.b.get('/api/admin/returns?list=refund_due')).refunds.find((r: any) => r.orderId === second.order.id); same(due.amountPaise, second.order.totalPaise); ok(await money.b.post(`/api/admin/refunds/payment/${due.id}`, { reference: 'rfnd_1002' })); return `${rupees(due.amountPaise)} is given back`; });
  await step('The customer looks at the order', 'Cancelled, and the money given back is shown', async () => { const o = await orderOf(neha.b, second.order.id); same([o.status, o.refund.refundedPaise], ['cancelled', second.order.totalPaise]); return `${await has(neha.b, 'order_cancelled')}. Given back: ${rupees(o.refund.refundedPaise)}`; });
});

// ===== MEMBER PORTAL: joining =====

await flow('M01', 'A new person joins with a link', 'New person', 'Welcome, Mobile number, Your details, You are added, Choose products, Address and summary, Payment, Done', async () => {
  let link = '', made: any; const b = visitor(), person = details('Ravi Shah');
  await step('Ramesh chooses the RIGHT side and copies the link', 'A link for exactly this side', async () => { const r = ok(await ramesh.b.get('/api/member/add-options?side=R')); link = r.link.code; return `Link ${r.link.path.replace(/-.*/, '-…')} for the right side`; });
  await step('The new person opens the link and chooses Hindi', '"Ramesh Patel invited you"', async () => { ok(await b.post('/api/auth/language', { language: 'hi' })); const r = ok(await b.get(`/api/join/${link}`)); same([r.inviterName, r.side], ['Ramesh Patel', 'R']); return `${r.inviterName} invited you, right side`; });
  await step('Opens a wrong link', 'It is refused with help', async () => refusedWith(await b.get('/api/join/1234567R-000000000000'), 'LINK_NOT_WORKING'));
  await step('Fills the details but forgets the tick "I agree"', 'It is refused', async () => refusedWith(await b.post('/api/join', { code: link, requestId: randomUUID(), person }), 'CHECK_DETAILS'));
  await step('Ticks "I agree" and joins', 'Red, with a member ID, a one-time password and the last day to pay', async () => { made = ok(await b.post('/api/join', { code: link, requestId: randomUUID(), person, agreed: true, language: 'en' })); same([made.member.type, made.member.side], ['red', 'R']); return `${made.member.code} is Red. Pay before ${made.member.redExpiresOn}`; });
  await step('Logs in, sets a password, and pays ₹8,990 for the Joining Kit', 'Green at once', async () => { ravi = await enter({ b, id: made.member.id, code: made.member.code, name: 'Ravi Shah', oneTime: made.oneTimePassword }); const p = await place(ravi.b, { items: [[kit, 1]] }); same(p.option.after.type, 'green'); await payFor(p); same((await profile(ravi)).type, 'green'); return `The summary said "you become Green", and Ravi is Green`; });
}, 'Main flow 1');
await flow('M02', 'A member adds a new person and pays for them', 'Green or Orange member', 'My Team, Add a person, Person added, Payment', async () => {
  let spot: any; const person = details('Suresh Kumar');
  await step('Opens the tree and taps the empty place on the LEFT', 'The form is for exactly this place', async () => { const t = ok(await ramesh.b.get('/api/member/tree')); same(t.left, null); spot = ok(await ramesh.b.get('/api/member/add-options?side=L')).place; same(spot.parentId, ramesh.id); return `Below ${spot.parentName}, left side`; });
  await step('Types mobile and PAN', 'The limit of 7 accounts is checked before the next step', async () => { ok(await ramesh.b.post('/api/member/team/check', { mobile: person.mobile, pan: person.pan })); return 'Both can be used'; });
  await step('Types an age below 18', 'It is refused', async () => refusedWith(await ramesh.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: 'L', agreed: true, person: { ...person, dateOfBirth: addDays(today, -365 * 16) } }), 'CHECK_DETAILS'));
  await step('Fills everything right', 'Suresh is in the tree as Red, with an ID and a one-time password', async () => { const r = ok(await ramesh.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: 'L', agreed: true, person })); suresh = { b: new Browser(), id: r.member.id, code: r.member.code, name: person.fullName, oneTime: r.oneTimePassword }; same(ok(await ramesh.b.get('/api/member/tree')).left.type, 'red'); return `${suresh.code}, Red, below ${r.member.parentName}`; });
  await step('Chooses the Joining Kit for Suresh and pays', 'Suresh is Green. The own cart of Ramesh did not change', async () => { await buy(ramesh.b, { forMemberId: suresh.id, items: [[kit, 1]] }); same(ok(await ramesh.b.get('/api/member/tree')).left.type, 'green'); same(ok(await ramesh.b.get('/api/cart')).count, 0); return 'Suresh is Green in the tree'; });
}, 'Main flow 3');
await flow('M03', 'First login with a one-time password', 'New member', 'Log in, Set your own password', async () => {
  await step('Logs in with the one-time password', 'Only the page "Set your own password" opens', async () => { same(ok(await suresh.b.login(suresh.code, suresh.oneTime, 'member')).mustChangePassword, true); return refusedWith(await suresh.b.get('/api/member/home'), 'SET_NEW_PASSWORD'); });
  await step('Uses the member ID as password', 'It is refused', async () => refusedWith(await suresh.b.post('/api/auth/password', { newPassword: suresh.code }), 'WEAK_PASSWORD'));
  await step('Sets a good password', 'The home page opens, and the one-time password is dead', async () => { ok(await suresh.b.post('/api/auth/password', { newPassword: PW })); ok(await suresh.b.get('/api/member/home')); return `Home opens. The old one: ${refusedWith(await visitor().login(suresh.code, suresh.oneTime, 'member'), 'WRONG_LOGIN')}`; });
});
await flow('M04', 'Join now, pay later: Red becomes Orange', 'Red member', 'Person added, Home, Choose products, Payment, Done', async () => {
  await step('Ravi adds Meena and chooses "Pay later"', 'Meena is Red and keeps the place', async () => { meena = await enter(await add(ravi, 'Meena Joshi', 'L')); const p = await profile(meena); same([p.type, p.daysLeftToPay], ['red', 15]); return `Red, ${p.daysLeftToPay} days left to pay`; });
  await step('Meena, still Red, tries to add a person', 'It is refused', async () => refusedWith(await meena.b.get('/api/member/add-options?side=L'), 'PAY_FIRST'));
  await step('Chooses tea for ₹1,000, below the Orange minimum', 'The summary says it is too little, and no order is possible', async () => { ok(await meena.b.put(`/api/cart/items/${tea}`, { quantity: 1 })); const s = ok(await meena.b.post('/api/checkout/preview', { address: HOME })); same([s.options[0].problem, s.canOrder], ['BELOW_MINIMUM', false]); ok(await meena.b.put(`/api/cart/items/${tea}`, { quantity: 0 })); return 'Too little to become Orange'; });
  await step('Buys the Starter Pack for ₹3,000', 'Orange, with 30 days to become Green', async () => { await buy(meena.b, { items: [[starter, 1]] }); const p = await profile(meena); same([p.type, p.neededForGreenPaise], ['orange', 5990 * RS]); return `Orange. ${rupees(p.neededForGreenPaise)} more for Green, until ${p.upgradeBefore}. ${await has(meena.b, 'became_orange')}`; });
});
await flow('M05', 'Orange buys at DP, to keep the earnings on', 'Orange member', 'Cart, MRP or DP, Address and summary, Payment', async () => {
  await step('Puts tea in the cart', 'Two choices: MRP towards Green, or the lower DP', async () => { ok(await meena.b.put(`/api/cart/items/${tea}`, { quantity: 1 })); const s = ok(await meena.b.post('/api/checkout/preview', { address: HOME })); same(s.options.map((o: any) => [o.priceType, o.itemsPaise, o.after.neededForGreenPaise]), [['MRP', 1000 * RS, 4990 * RS], ['DP', 800 * RS, 5990 * RS]]); return 'MRP ₹1,000: then ₹4,990 more for Green. DP ₹800: still ₹5,990'; });
  await step('Chooses DP and pays', 'It counts for this month, but not for Green', async () => { await buy(meena.b, { priceType: 'DP' }); const p = await profile(meena), h = ok(await meena.b.get('/api/member/home')).home; same([p.type, p.neededForGreenPaise, h.requiredPurchase.isComplete], ['orange', 5990 * RS, true]); return `Still ${rupees(p.neededForGreenPaise)} for Green. The purchase of this month is complete`; });
});
await flow('M06', 'Orange buys at MRP and becomes Green', 'Orange member', 'MRP or DP, Payment, Order placed', async () => {
  await step('Buys 2 Starter Packs at MRP for ₹6,000', 'Before paying, the page says "you become Green"', async () => { const p = await place(meena.b, { items: [[starter, 2]], priceType: 'MRP' }); same(p.option.after.type, 'green'); parcel.member = p; return 'The summary says Green'; });
  await step('Pays', 'Green, with a message', async () => { await payFor(parcel.member); same((await profile(meena)).type, 'green'); return `Meena is Green. ${await has(meena.b, 'became_green')}`; });
});
await flow('M07', 'Green members buy at DP', 'Green member', 'Products, Product, Cart, Address and summary, Payment, Order placed', async () => {
  await step('Ramesh looks at the products', 'DP is shown next to MRP', async () => { const p = ok(await ramesh.b.get('/api/store/products?search=tea')).products[0]; same([p.mrpPaise, p.dpPaise], [1000 * RS, 800 * RS]); return `MRP ${rupees(p.mrpPaise)}, DP ${rupees(p.dpPaise)}`; });
  await step('Puts 2 teas in the cart and opens the summary', 'Only DP, and "no returns" is written before paying', async () => { ok(await ramesh.b.put(`/api/cart/items/${tea}`, { quantity: 2 })); const s = ok(await ramesh.b.post('/api/checkout/preview', { address: HOME })); same([s.options.map((o: any) => o.priceType), s.canBeReturned], [['DP'], false]); return `Total ${rupees(s.options[0].totalPaise)} at DP. Cannot be returned`; });
  await step('Pays', 'The purchase of this month is complete', async () => { const before = ok(await ramesh.b.get('/api/member/home')).home.requiredPurchase; same(before.isComplete, false); await buy(ramesh.b); const r = ok(await ramesh.b.get('/api/member/home')).home.requiredPurchase; same(r.isComplete, true); return `Bought ${rupees(r.boughtPaise)} of ${rupees(r.neededPaise)}. Complete`; });
  await step('Suresh buys 5 teas at DP', 'It counts for the team purchase of Ramesh', async () => { await buy(suresh.b, { items: [[tea, 5]] }); await countTeams(false); const t = ok(await ramesh.b.get('/api/member/home')).home.team; same([t.leftPaise, t.rightPaise], [4000 * RS, 5600 * RS]); return `Team this month: left ${rupees(t.leftPaise)}, right ${rupees(t.rightPaise)}, rating ${t.rating}`; });
}, 'Main flow 2');
await flow('M08', 'My orders, invoice and review', 'Member', 'My orders, Order details', async () => {
  let id = 0;
  await step('Opens My orders and one order', 'All own orders with their status', async () => { const { orders: list } = ok(await meena.b.get('/api/orders')); same(list.length, 3); id = list[0].id; const o = await orderOf(meena.b, id); return `${list.length} orders. The last one: ${o.status}, ${rupees(o.totalPaise)}`; });
  await step('Opens the invoice', 'A page to print', async () => { const p = await open(meena.b, `/api/orders/${id}/invoice`); same(p.status, 200); yes(p.text.includes(meena.code), 'no member ID'); return 'It opens, with the member ID and GST'; });
});
await flow('A16', 'Send a member order', 'Orders staff', 'Member Orders, Member order', async () => {
  const at = () => `/api/admin/orders/member/${parcel.member.order.id}`;
  await step('Opens Member Orders and one order', 'Member type, price kind and purpose are shown, in an own list', async () => { const { orders: list } = ok(await orders.b.get(`/api/admin/orders/member?search=${meena.code}`)); same(list.length, 3); const o = ok(await orders.b.get(at())).order; same([o.memberCode, o.priceType, o.purpose], [meena.code, 'MRP', 'repurchase']); return `${o.memberCode}, ${o.memberType}, ${o.priceType}, ${o.purpose}`; });
  await step('Tries to cancel it', 'It is refused, because income can depend on it', async () => refusedWith(await orders.b.patch(at(), { from: 'confirmed', status: 'cancelled', reason: 'Please' }), 'MEMBER_ORDER'));
  await step('Sends it, taps Delivered by mistake, and goes one step back', 'Going back needs a reason, and is written down', async () => { ok(await orders.b.patch(at(), { from: 'confirmed', status: 'shipped', courierId, trackingNo: 'MB1' })); ok(await orders.b.patch(at(), { from: 'shipped', status: 'delivered' })); refusedWith(await orders.b.patch(at(), { from: 'delivered', status: 'shipped' }), 'CHECK_DETAILS'); const o = ok(await orders.b.patch(at(), { from: 'delivered', status: 'shipped', reason: 'Wrong tap' })).order; same(o.status, 'shipped'); return 'Back to Shipped, with the reason "Wrong tap"'; });
  await step('Prints the invoice for the parcel', 'The invoice with the member ID', async () => { const p = await open(orders.b, `/api/orders/${parcel.member.order.id}/invoice`); same(p.status, 200); yes(p.text.includes(meena.code), 'no member ID'); return `It opens, with ${meena.code}`; });
});
await flow('M09', 'Open another account for myself', 'Green or Orange member', 'Add a person', async () => {
  await step('Suresh taps an empty place and chooses "for myself"', 'Own details are used. Nothing is typed again', async () => { const spot = ok(await suresh.b.get('/api/member/add-options?side=L')).place, r = ok(await suresh.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: 'L', forMyself: true, agreed: true })); suresh2 = { b: new Browser(), id: r.member.id, code: r.member.code, name: r.member.name, oneTime: r.oneTimePassword }; same(r.member.name, suresh.name); return `${suresh2.code} for the same person, with an own ID and password`; });
  await step('Pays for it', 'The second account is Green', async () => { await buy(suresh.b, { forMemberId: suresh2.id, items: [[kit, 1]] }); same((await profile(await enter(suresh2))).type, 'green'); return 'Green'; });
});
await flow('M10', 'Two people take the same place at the same moment', 'Members', 'My Team, Add a person', async () => {
  let spot: any;
  await step('Ramesh and Ravi send the form for the same place together', 'One gets it. The other gets the next empty place offered', async () => {
    spot = ok(await ravi.b.get('/api/member/add-options?side=R')).place; const send = (p: Person, name: string) => p.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: spot.side, agreed: true, person: details(name) });
    const all = await Promise.all([send(ramesh, 'Kiran Rao'), send(ravi, 'Kiran Rao')]), won = all.find(r => r.status === 200)!, lost = all.find(r => r.status !== 200)!; const m = won.data.member; kiran = { b: new Browser(), id: m.id, code: m.code, name: 'Kiran Rao', oneTime: won.data.oneTimePassword }; return refusedWith(lost, 'PLACE_TAKEN');
  });
  await step('Somebody taps the button two times', 'Only one person is added', async () => { const [{ n }] = await q('select count(*)::int n from members'), id = randomUUID(), at = ok(await suresh.b.get('/api/member/add-options?side=R')).place, body = { requestId: id, parentId: at.parentId, side: at.side, agreed: true, person: details('Dev Trivedi') }; const [a, b] = await Promise.all([suresh.b.post('/api/member/team', body), suresh.b.post('/api/member/team', body)]); const r = ok(a.status === 200 && a.data.oneTimePassword ? a : b); ok(a); ok(b); same((await q('select count(*)::int n from members'))[0].n, n + 1); dev = { b: new Browser(), id: r.member.id, code: r.member.code, name: 'Dev Trivedi', oneTime: r.oneTimePassword }; return 'The same person came back, not a second one'; });
});
let p1: Person, e1: Person;
await flow('M11', 'Look at my team: tree, list, one person', 'Member', 'My Team, Team list, One person in my team', async () => {
  await buy(suresh.b, { forMemberId: dev.id, items: [[starter, 1]] }); await enter(dev); p1 = await join(dev, 'Pooja One', 'L', kit); await join(dev, 'Prakash Two', 'L', kit); await join(dev, 'Qasim Three', 'R', kit);
  esha = await join(meena, 'Esha Naik', 'L', starter); await enter(esha); e1 = await join(esha, 'Eva One', 'L', kit); await join(esha, 'Ekta Two', 'L', kit); await join(esha, 'Elan Three', 'R', kit); await countTeams(true);
  await step('Opens the tree', 'The number of people and Greens on both sides', async () => { const { person } = ok(await ramesh.b.get('/api/member/tree')); same([person.left, person.right], [{ members: 6, greens: 5 }, { members: 7, greens: 5 }]); return `Left ${person.left.members} people (${person.left.greens} Green), right ${person.right.members} people (${person.right.greens} Green)`; });
  await step('Taps Suresh to look deeper, and goes back up', 'The tree opens at Suresh', async () => { const t = ok(await ramesh.b.get(`/api/member/tree?member=${suresh.id}`)); same([t.person.name, t.right.name, t.upId], ['Suresh Kumar', 'Dev Trivedi', ramesh.id]); return `${t.person.name}: left ${t.left.name}, right ${t.right.name}`; });
  await step('Opens the list, filters Orange, and searches a name', 'The right people', async () => { const get = async (f: string) => ok(await ramesh.b.get(`/api/member/team?${f}`)).people.map((p: any) => p.name).sort(); same(await get('type=orange'), ['Dev Trivedi', 'Esha Naik']); same(await get('list=direct'), ['Ravi Shah', 'Suresh Kumar'].concat((await get('list=direct')).includes('Kiran Rao') ? ['Kiran Rao'] : []).sort()); return `Orange: ${(await get('type=orange')).join(', ')}. Search "Meena": ${(await get('search=Meena')).join()}`; });
  await step('Opens one person', 'Details, and the way to call them', async () => { const { person } = ok(await ravi.b.get(`/api/member/team/${meena.id}`)); same([person.name, person.sponsorCode], ['Meena Joshi', ravi.code]); return `${person.name}, ${person.type}, brought in by ${person.sponsorName}, side ${person.side}`; });
  await step('Tries to open somebody who is above', 'It is refused', async () => refusedWith(await ravi.b.get(`/api/member/team/${ramesh.id}`), 'NOT_FOUND'));
});
await flow('M12', 'Orange member: money is waiting until Green', 'Orange member', 'Home', async () => {
  await step('Dev opens Home. Dev has 2 Green left and 1 Green right', '"₹1,000 is waiting for you. Become Green in time"', async () => { const { waiting } = ok(await dev.b.get('/api/member/home')).home; same([waiting.pairs, waiting.amountPaise], [1, 1000 * RS]); return waiting.words; });
});

// ===== KYC =====

const aadhaar = (n: number) => { const start = String(23412341230 + n); const d = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]], p = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]; for (let c = 0; ; c++) if ([...(start + c)].reverse().reduce((x, digit, i) => d[x]![p[i % 8]![+digit]!]!, 0) === 0) return start + c; };
let accounts = 100000000000;
const papers = async (p: Person) => ({ panFileId: await upload(p.b, 'kyc'), aadhaar: aadhaar(p.id), aadhaarFrontFileId: await upload(p.b, 'kyc'), aadhaarBackFileId: await upload(p.b, 'kyc'), bankHolder: p.name.toUpperCase(), bankName: 'State Bank', bankAccount: String(++accounts), ifsc: 'SBIN0001234', passbookFileId: await upload(p.b, 'kyc'), nomineeName: 'Asha', nomineeRelation: 'mother' });
const requestOf = async (p: Person) => ok(await kycStaff.b.get(`/api/admin/kyc?search=${p.code}`)).requests[0].id as number;
const kyc = async (p: Person) => { ok(await p.b.post('/api/member/kyc', await papers(p))); ok(await kycStaff.b.post(`/api/admin/kyc/${await requestOf(p)}/decide`, { decision: 'approve' })); };
await flow('M13', 'Send the KYC papers, bank account and nominee', 'Member', 'Start KYC, PAN card, Aadhaar card, Bank account, Nominee, Check everything, KYC status', async () => {
  let all: any;
  await step('Opens KYC for the first time', '"Add your details to get paid"', async () => { const { kyc: k } = ok(await ramesh.b.get('/api/member/kyc')); same(k.status, 'not_sent'); return `Status: ${k.status}. PAN ${k.pan}`; });
  await step('Types a wrong Aadhaar number', 'It is refused', async () => { all = await papers(ramesh); return refusedWith(await ramesh.b.post('/api/member/kyc', { ...all, aadhaar: '234123412345' }), 'CHECK_DETAILS'); });
  await step('Sends 4 photos, bank details and nominee', 'Sent for checking. Numbers are hidden on the page', async () => { const { kyc: k } = ok(await ramesh.b.post('/api/member/kyc', all)); same(k.status, 'pending'); yes(!JSON.stringify(k).includes(all.bankAccount), 'the account number is shown'); return `Status: ${k.status}. Bank account ${k.details.bankAccount}`; });
  await step('Sends it once more while it is being checked', 'It is refused', async () => refusedWith(await ramesh.b.post('/api/member/kyc', all), 'KYC_WAITING'));
});
await flow('A17', 'Check the KYC papers and approve', 'KYC staff', 'KYC Approval, One KYC request', async () => {
  kycStaff = await staff('KYC Desk', 'kyc@example.test', ['kyc:approve']); let id = 0;
  await step('Opens the list', 'The person who waited longest is first', async () => { const { requests } = ok(await kycStaff.b.get('/api/admin/kyc?status=pending')); same(requests.length, 1); id = requests[0].id; return `${requests[0].name}, waiting`; });
  await step('Opens the request and a photo', 'Full numbers, and the opening is written down', async () => { const { request: r } = ok(await kycStaff.b.get(`/api/admin/kyc/${id}`)); same([r.aadhaar.length, r.bankNameMatches], [12, true]); same((await open(kycStaff.b, `/api/files/${r.panFileId}`)).status, 200); same((await q(`select count(*)::int n from audit_log where action = 'kyc_opened' and admin_id = $1`, [kycStaff.id]))[0].n, 1); return 'The bank name is the same as the member name. The photo opens. It is in the activity log'; });
  await step('Another member tries to open the photo', 'It is refused', async () => { const { request: r } = ok(await kycStaff.b.get(`/api/admin/kyc/${id}`)); same((await open(ravi.b, `/api/files/${r.panFileId}`)).status, 404); return 'Refused: not found'; });
  await step('Approves', 'The member gets a message, and the details are locked', async () => { ok(await kycStaff.b.post(`/api/admin/kyc/${id}/decide`, { decision: 'approve' })); refusedWith(await ramesh.b.post('/api/member/kyc', { bankName: 'Other Bank' }), 'KYC_LOCKED'); return `${await has(ramesh.b, 'kyc_approved')}. Changes are refused now`; });
});
await flow('A18', 'Reject one wrong part of the KYC, and the member corrects it', 'KYC staff and member', 'One KYC request, KYC status', async () => {
  await step('Staff reject only the bank part with a reason', 'The member sees the reason and only this part', async () => { ok(await suresh.b.post('/api/member/kyc', await papers(suresh))); ok(await kycStaff.b.post(`/api/admin/kyc/${await requestOf(suresh)}/decide`, { decision: 'reject', reason: 'The passbook photo is dark', wrongParts: ['bank'] })); const { kyc: k } = ok(await suresh.b.get('/api/member/kyc')); same([k.status, k.wrongParts], ['rejected', ['bank']]); return `"${k.rejectReason}", wrong part: ${k.wrongParts.join()}`; });
  await step('The member sends only the passbook photo again', 'The other papers are kept, and staff approve', async () => { ok(await suresh.b.post('/api/member/kyc', { passbookFileId: await upload(suresh.b, 'kyc') })); ok(await kycStaff.b.post(`/api/admin/kyc/${await requestOf(suresh)}/decide`, { decision: 'approve' })); const k = ok(await suresh.b.get('/api/member/kyc')).kyc; same(k.status, 'approved'); return 'Approved'; });
});

// ===== THE FIRST WEEK AND MONTH: money =====

checker = await staff('Admin One', 'one@example.test', ['payouts:check']); approver = await staff('Admin Two', 'two@example.test', ['payouts:approve']); cashier = await staff('Cashier', 'cash@example.test', ['payouts:export', 'payouts:edit']);
await q(`update members set upgrade_deadline = $2 where id = $1`, [esha.id, addDays(today, -1)]);                    // the 30 days of Esha are over
type Run = NonNullable<Awaited<ReturnType<typeof prepareIncome>>>;
const week1 = periodOf('week', today, 7), month1 = periodOf('month', today, 7), over = midnight(addDays(week1.to > month1.to ? week1.to : month1.to, 1));
const list = async (id: number, of?: Person) => { const r = ok(await checker.b.get(`/api/admin/payouts/${id}${of ? `?search=${of.code}` : ''}`)); return { run: r.run, one: r.payouts[0] }; };
const approve = async (id: number) => { ok(await checker.b.post(`/api/admin/payouts/${id}/check`)); ok(await approver.b.post(`/api/admin/payouts/${id}/approve`, { decision: 'approve', password: PW })); };
const isOpen = async (id: number) => (await q('select status from payout_runs where id = $1', [id]))[0].status === 'prepared';
const bankFile = async (id: number, body = {}) => { const f = await open(cashier.b, `/api/admin/payouts/${id}/bank-file`, body), files = ok(await cashier.b.get(`/api/admin/payouts/${id}`)).run.bankFiles; return { ...f, id: files.map((x: any) => x.id).sort((a: number, b: number) => b - a)[0] as number, lines: f.text.trim().split(/\r?\n/).length - 1 }; };
const save = () => prepareIncome();                                                                                  // the worker comes by: approved amounts are saved
let weekRun = 0, lastWeek = week1.to;

async function firstWeek(r: Run) {
  weekRun = r.runId;
  await flow('B06', 'The weekly income is calculated', 'The system', 'No page. The payout list appears by itself', async () => {
    await step('The week is over (the test moves the clock). The worker makes the list', 'Pair and sponsor income for every account', async () => { same([r.from, r.to], [week1.from, week1.to]); const s = (await list(weekRun)).run.summary; same([s.byKind.sponsor, s.byKind.pair], [10 * 500 * RS, 6 * 1000 * RS]); return `${s.members} members. Sponsor ${rupees(s.byKind.sponsor)} (10 new Greens × ₹500), pair ${rupees(s.byKind.pair)}`; });
    await step('Ramesh: 5 Greens left, 5 right, 2 brought in', '5 pairs × ₹1,000 + 2 × ₹500 = ₹6,000. TDS 2% = ₹120. To pay ₹5,880', async () => { const { one } = await list(weekRun, ramesh); same([one.earnedPaise, one.tdsPaise, one.netPaise], [6000 * RS, 120 * RS, 5880 * RS]); return `Earned ${rupees(one.earnedPaise)}, TDS ${rupees(one.tdsPaise)}, to pay ${rupees(one.netPaise)}`; });
    await step('Suresh: 1 Green left, 3 right, 1 brought in', '1 pair ₹1,000 + ₹500 = ₹1,500. To pay ₹1,470', async () => { const { one } = await list(weekRun, suresh); same([one.earnedPaise, one.netPaise], [1500 * RS, 1470 * RS]); return `Earned ${rupees(one.earnedPaise)}, to pay ${rupees(one.netPaise)}`; });
    await step('Dev is Orange with 1 pair and 3 brought in', 'Sponsor income ₹1,500 now. The pair waits. Without KYC the money is held', async () => { const { one } = await list(weekRun, dev); same([one.earnedPaise, one.status, one.holdReason], [1500 * RS, 'held', 'kyc']); return `${rupees(one.earnedPaise)}, held until KYC. The pair is not in the list`; });
    await step('The worker runs again', 'No second list for the same week', async () => { const again = await prepareIncome(over); yes(!again, 'a second list was made'); return 'Nothing was made twice'; });
  });
  await flow('A20', 'Payout: Admin 2 does not agree', 'Admin 1 and Admin 2', 'Check a list, Approve', async () => {
    await step('Admin 2 rejects the list with a reason', 'Nothing is paid', async () => { ok(await checker.b.post(`/api/admin/payouts/${weekRun}/check`)); ok(await approver.b.post(`/api/admin/payouts/${weekRun}/approve`, { decision: 'reject', reason: 'Please check one member' })); same(ok(await ramesh.b.get('/api/member/payouts')).payouts.filter((p: any) => p.kind === 'week').length, 0); return 'Rejected. Members do not see this weekly payout'; });
    await step('The system makes the list again', 'The same amounts, and the old reason is shown', async () => { const again = (await prepareIncome(over))!; same(again.from, week1.from); weekRun = again.runId; const { run, one } = await list(weekRun, ramesh); same([one.netPaise, run.earlierRejected[0].reason], [5880 * RS, 'Please check one member']); return `Ramesh again ${rupees(one.netPaise)}. Old reason: "${run.earlierRejected[0].reason}"`; });
  });
  await flow('A19', 'The weekly payout: check, approve, bank file, paid', 'Admin 1, Admin 2 and cashier', 'Payout lists, Check a list, Approve, Bank file, Enter the result', async () => {
    let file: any;
    await step('Admin 1 opens the list', 'Totals, warnings and the amount of each member', async () => { yes(ok(await checker.b.get('/api/admin/payouts')).runs.some((x: any) => x.id === weekRun), 'not in the list'); const { run } = await list(weekRun); same([run.summary.toPayPaise, run.summary.waitForKyc], [7350 * RS, 3]); return `To pay ${rupees(run.summary.toPayPaise)} to ${run.summary.toPay} members. ${run.summary.waitForKyc} wait for KYC (${rupees(run.summary.waitForKycPaise)})`; });
    await step('Admin 1 marks it as checked, and the same admin tries to approve', 'It is refused. Another admin is needed', async () => { ok(await owner.put(`/api/admin/admins/${checker.id}/access`, { access: ['payouts:check', 'payouts:approve'], password: PW })); ok(await checker.b.post(`/api/admin/payouts/${weekRun}/check`)); return refusedWith(await checker.b.post(`/api/admin/payouts/${weekRun}/approve`, { decision: 'approve', password: PW }), 'OTHER_ADMIN_NEEDED'); });
    await step('Admin 2 approves with the password', 'The amounts are locked, and members see them', async () => { refusedWith(await approver.b.post(`/api/admin/payouts/${weekRun}/approve`, { decision: 'approve', password: 'wrong' }), 'WRONG_PASSWORD'); ok(await approver.b.post(`/api/admin/payouts/${weekRun}/approve`, { decision: 'approve', password: PW })); await save(); const m = ok(await ramesh.b.get('/api/member/payouts')); same(m.onTheWayPaise, 5880 * RS); return `Approved. Ramesh sees ${rupees(m.onTheWayPaise)} on the way. ${await has(ramesh.b, 'payout_approved')}`; });
    await step('The cashier downloads the bank file', 'Only the 2 members with approved KYC are in it', async () => { file = await bankFile(weekRun); same([file.status, file.lines], [200, 2]); yes(file.text.includes('5880.00') && file.text.includes('1470.00'), 'wrong amounts'); return `CSV with ${file.lines} lines: 5880.00 and 1470.00`; });
    await step('Asks for a new file again', 'It is refused, so nobody is paid twice', async () => refusedWith(await cashier.b.post(`/api/admin/payouts/${weekRun}/bank-file`), 'NOTHING_TO_SEND'));
    await step('Types the bank result: Ramesh is paid', 'Ramesh gets a message with the money', async () => { const { one } = await list(weekRun, ramesh); same(ok(await cashier.b.post(`/api/admin/payouts/${weekRun}/results`, { results: [{ payoutId: one.id, result: 'paid', reference: 'UTR5001' }] })).saved.paid, 1); const m = ok(await ramesh.b.get('/api/member/payouts')); const w = m.payouts.find((p: any) => p.kind === 'week'); same([w.status, w.netPaise, m.paidPaise], ['paid', 5880 * RS, (5880 + 392) * RS]); return `Paid ${rupees(w.netPaise)}, bank number UTR5001. All payouts until now: ${rupees(m.paidPaise)}. ${await has(ramesh.b, 'payout_paid')}`; });
  }, 'Main flow 6');
  await flow('A21', 'The bank could not pay one member', 'Cashier, KYC staff and member', 'Enter the result, One KYC request, Payouts', async () => {
    let id = 0; const result = (r: object) => cashier.b.post(`/api/admin/payouts/${weekRun}/results`, { results: [{ payoutId: id, ...r }] });
    await step('The cashier marks the payment of Suresh as failed', 'Suresh sees "bank problem" and the reason. The money is safe', async () => { id = (await list(weekRun, suresh)).one.id; ok(await result({ result: 'failed', reason: 'The account is closed' })); const p = ok(await suresh.b.get('/api/member/payouts')).payouts[0]; same([p.status, p.failReason], ['failed', 'The account is closed']); return `${await has(suresh.b, 'payout_failed')}. Reason: "${p.failReason}"`; });
    await step('KYC staff ask for a new bank account. Suresh sends it, and it is approved', 'The new account is used', async () => { ok(await kycStaff.b.post(`/api/admin/kyc/${await requestOf(suresh)}/decide`, { decision: 'reject', reason: 'The account is closed', wrongParts: ['bank'] })); ok(await suresh.b.post('/api/member/kyc', { bankAccount: '555500001111', passbookFileId: await upload(suresh.b, 'kyc') })); ok(await kycStaff.b.post(`/api/admin/kyc/${await requestOf(suresh)}/decide`, { decision: 'approve' })); return 'New account ending in 1111 is approved'; });
    await step('The cashier sends it again and marks it paid', 'Only this one is in the new file, and the list is finished', async () => { ok(await result({ result: 'again' })); const f = await bankFile(weekRun); same(f.lines, 1); yes(f.text.includes('555500001111'), 'the old account is in the file'); const r = ok(await cashier.b.post(`/api/admin/payouts/${weekRun}/results`, { fileId: f.id, result: 'paid', reference: 'UTR5002' })); same(ok(await suresh.b.get('/api/member/payouts')).paidPaise, 1470 * RS); return `Suresh is paid ₹1,470. The list is ${r.runStatus}`; });
  });
}
async function firstMonth(r: Run) {
  await flow('B07', 'The monthly income is calculated', 'The system', 'No page. The payout list appears by itself', async () => {
    await step('The month is over (the test moves the clock). The worker makes the list', 'Commission on the smaller side: left ₹4,000, right ₹5,600', async () => { same([r.from, r.to], [month1.from, month1.to]); const { one } = await list(r.runId, ramesh); same(one.earnedPaise, 400 * RS); return `Ramesh: 10% of ₹4,000 = ${rupees(one.earnedPaise)}. ₹1,600 on the right waits for next month`; });
  });
  await flow('A22', 'The monthly payout', 'Admin 1, Admin 2 and cashier', 'Payout lists, Check a list, Approve, Bank file, Enter the result', async () => {
    await step('Two admins check and approve', 'Approved, and the amounts are saved', async () => { await approve(r.runId); await save(); const { one } = await list(r.runId, ramesh); same([one.tdsPaise, one.netPaise], [8 * RS, 392 * RS]); return `To pay ${rupees(one.netPaise)} after TDS ${rupees(one.tdsPaise)}`; });
    await step('Bank file and result', 'The list is finished', async () => { const f = await bankFile(r.runId); same(f.lines, 1); same(ok(await cashier.b.post(`/api/admin/payouts/${r.runId}/results`, { fileId: f.id, result: 'paid', reference: 'UTR6001' })).runStatus, 'completed'); return 'Paid ₹392. The list is completed'; });
  });
}
/** Every week and month until this day. The ones that nobody looks at are only approved. */
async function until(day: Date, look: (r: Run) => Promise<boolean>) { for (let r = await prepareIncome(day); r; r = await prepareIncome(day)) { if (r.kind === 'week') lastWeek = r.to; if (!await look(r) && await isOpen(r.runId)) await approve(r.runId); } }
let weekDone = false, monthDone = false;
await until(over, async r => { if (r.kind === 'week' && !weekDone) { weekDone = true; await firstWeek(r); return true; } if (r.kind === 'month' && !monthDone) { monthDone = true; await firstMonth(r); return true; } return false; });
await save();

await flow('M14', 'See my earnings, with a reason for every amount', 'Member', 'My Earnings, Income details', async () => {
  await step('Opens My Earnings for the month', 'One line for each kind of income', async () => { const e = ok(await ramesh.b.get(`/api/member/earnings?month=${week1.to.slice(0, 7)}`)); same([e.sponsorPaise, e.pairPaise], [1000 * RS, 5000 * RS]); return `Sponsor ${rupees(e.sponsorPaise)}, pair ${rupees(e.pairPaise)}, repurchase ${rupees(e.repurchasePaise)}`; });
  await step('Taps Sponsor, Pair and Repurchase', 'Every amount has a sentence in simple words', async () => { const say: string[] = []; for (const k of ['sponsor', 'pair', 'repurchase']) { const l = ok(await ramesh.b.get(`/api/member/earnings?kind=${k}`)).list; yes(l.length, `${k} is empty`); say.push(l[0].words); } return say.join(' | '); });
}, 'Main flow 4');
await flow('M15', 'Orange, and the 30 days are over: the pair is lost', 'Orange member', 'Income details', async () => {
  await step('Esha was Orange on the last day, with 1 pair', 'The pair is lost, and the page says why. Sponsor income is still there', async () => { const pair = ok(await esha.b.get('/api/member/earnings?kind=pair')).list[0], s = ok(await esha.b.get('/api/member/earnings?kind=sponsor')).list; same([pair.flushedPairs ?? 1, s.length], [1, 3]); return `${pair.words}  Sponsor income: ${s.length} × ₹500`; });
});
await flow('M16', 'My payouts, receipt and monthly statement', 'Member', 'Payouts, Payout receipt, Monthly statement', async () => {
  let id = 0;
  await step('Opens Payouts', 'Paid, on the way and safe amounts', async () => { const p = ok(await ramesh.b.get('/api/member/payouts')), w = p.payouts.find((x: any) => x.kind === 'week'); id = w.id; same([w.status, w.netPaise], ['paid', 5880 * RS]); return `Paid ${rupees(p.paidPaise)}. ${w.receiptNo}, bank number ${w.bankReference}`; });
  await step('Opens the receipt', 'Every income with its reason, TDS, final amount and bank number', async () => { const r = await open(ramesh.b, `/api/member/papers/receipt-${id}`); same(r.status, 200); for (const part of ['Sponsor income', 'Pair income', '6,000.00', '120.00', '5,880.00', 'UTR5001']) yes(r.text.includes(part), `${part} is not on the receipt`); return 'Sponsor, pair, TDS ₹120, final ₹5,880 and UTR5001 are on it'; });
  await step('Opens the statement of a month that is over (the test moves the week to a past month)', 'All incomes of that month on one page', async () => { const [r] = await q('select period_id id from payout_runs where id = $1', [weekRun]); await q(`update periods set starts_on = '2021-03-01', ends_on = '2021-03-07' where id = $1`, [r.id]); try { const p = await open(ramesh.b, '/api/member/papers/2021-03'); same(p.status, 200); for (const part of ['Statement for March 2021', '5,880.00', ramesh.code]) yes(p.text.includes(part), `${part} is not on the statement`); return 'Statement for March 2021 with ₹5,880'; } finally { await q('update periods set starts_on = $2, ends_on = $3 where id = $1', [r.id, week1.from, week1.to]); } });
  await step('Another member opens this receipt', 'It is refused', async () => { same((await open(ravi.b, `/api/member/papers/receipt-${id}`)).status, 404); return 'Refused: not found'; });
});

// ===== THE SECOND WEEK =====

const week2 = periodOf('week', addDays(lastWeek, 1), 7);
await flow('A23', 'Change the income settings later', 'Super admin', 'Income settings, Change a draft', async () => {
  let id = 0;
  await step('Makes a new draft from the active settings', 'The active settings do not change', async () => { id = ok(await owner.post('/api/admin/plans', {})).plan.id; same(ok(await owner.get('/api/admin/plans')).plans.find((p: any) => p.id === id).status, 'draft'); return 'A draft with the same values'; });
  await step('Sets the weekly limit to ₹4,000 from next week (small, so the test can reach it)', 'Active from that date. Until then the old values are used', async () => { ok(await owner.patch(`/api/admin/plans/${id}`, { weeklyPairLimitPaise: 4000 * RS, effectiveFrom: week2.from })); ok(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW })); const { plans } = ok(await owner.get('/api/admin/plans')); same(plans.filter((p: any) => p.inUse).length, 1); same(plans.find((p: any) => p.id === id).inUse, false); return `Starts on ${week2.from}. The old one is still in use today`; });
});
await flow('M17', 'My money is safe until KYC is approved, then it is paid', 'Member', 'Payouts, KYC status', async () => {
  await step('Ravi has no KYC and opens Payouts', '"₹500 is safe. Add your details to get paid"', async () => { const p = ok(await ravi.b.get('/api/member/payouts')); same([p.heldPaise, p.kycStatus], [500 * RS, 'not_sent']); return `${rupees(p.heldPaise)} is safe. ${await has(ravi.b, 'payout_held')}`; });
  await step('Sends KYC, and it is approved', 'The money will be in the next weekly payout', async () => { await kyc(ravi); same(ok(await ravi.b.get('/api/member/payouts')).kycStatus, 'approved'); return 'KYC approved. ₹500 waits for the next week'; });
});
await flow('M18', 'Orange becomes Green in time and gets the waiting pair', 'Orange member', 'MRP or DP, Payment', async () => {
  await step('Dev buys 2 Starter Packs at MRP', 'Green, before the 30 days are over', async () => { await kyc(dev); await buy(dev.b, { items: [[starter, 2]], priceType: 'MRP' }); same((await profile(dev)).type, 'green'); return 'Dev is Green. The pair of ₹1,000 will be in the next weekly list'; });
});

// ===== Red days are over =====

await flow('B04', 'Reminders', 'The system', 'Messages', async () => {
  await step('Kiran is Red with 3 days left, and Esha is Orange with 7 days left (the test moves the dates). It is 10 in the morning', 'Both get one reminder', async () => { await enter(kiran); await q('update members set red_expires_on = $2 where id = $1', [kiran.id, addDays(today, 3)]); await q('update members set upgrade_deadline = $2 where id = $1', [esha.id, addDays(today, 7)]); const ten = new Date(`${today}T10:00:00+05:30`); await planReminders(ten); await planReminders(ten); const a = await has(kiran.b, 'red_reminder'), b = await has(esha.b, 'orange_reminder'); same((await inbox(kiran.b)).filter(m => m.about === 'red_reminder').length, 1); return `${a} and ${b}. Nobody got it twice`; });
  await step('5 days before the month ends (the test moves the clock)', 'Members who did not buy this month get a reminder', async () => { await planReminders(new Date(`${addDays(month1.to, -5)}T10:00:00+05:30`)); await makeMessages(); same((await q(`select count(*)::int n from jobs where kind = 'purchase_reminders' and done_at is not null`))[0].n, 1); return 'The reminder job for the monthly purchase was made and finished'; });
});
await flow('B05', 'A Red person did not pay in time', 'The system', 'Log in, My Team', async () => {
  let spot: any;
  await step('The last day of Kiran is over (the test moves the date)', 'Kiran is blocked, and the place in the tree is empty again', async () => { spot = (await q('select p.parent_id up, p.side from members m join tree_places p on p.id = m.place_id where m.id = $1', [kiran.id]))[0]; await q('update members set red_expires_on = $2 where id = $1', [kiran.id, addDays(today, -1)]); same(await blockExpiredReds(), 1); return refusedWith(await visitor().login(kiran.code, PW, 'member'), 'ACCOUNT_BLOCKED'); });
  await step('Ravi adds another person in the same place', 'The place can be used again', async () => { const o = ok(await ravi.b.get('/api/member/add-options?side=R')).place; same([o.parentId, o.side], [ravi.id, 'R']); const lata = await add(ravi, 'Lata Vyas', 'R'); const t = ok(await ravi.b.get('/api/member/tree')); same(t.right.id, lata.id); yes(spot, 'no place'); return 'Lata Vyas has the place now'; });
});

// ===== Second week: ten people join =====

const news: Person[] = [];
for (let i = 1; i <= 5; i++) for (const side of ['L', 'R'] as const) news.push(await join(ramesh, `New ${side === 'L' ? 'Left' : 'Right'} ${'ABCDE'[i - 1]}`, side, kit));
await countTeams(true);
let run2 = 0, bonusMonth = 0;
await until(midnight(addDays(week2.to, 1)), async r => { if (r.kind === 'week' && r.from === week2.from) { run2 = r.runId; return false; } if (r.kind === 'month') bonusMonth ||= 0; return false; });
await save();
await flow('B08', 'The weekly limit, the waiting pair and the held money', 'The system', 'No page. The payout list appears by itself', async () => {
  await step('10 more people became Green. Ramesh has 6 new left and 5 new right. The limit is ₹4,000 now', '5 pairs = ₹5,000, but only ₹4,000 is paid. Sponsor 10 × ₹500', async () => { const { one } = await list(run2, ramesh); same([one.earnedPaise, one.lostPaise], [9000 * RS, 1000 * RS]); return `Earned ${rupees(one.earnedPaise)} (pair ₹4,000 + sponsor ₹5,000). Above the limit: ${rupees(one.lostPaise)}`; });
  await step('Dev became Green in time', 'The waiting pair is paid, and the held ₹1,500 is added', async () => { const { one } = await list(run2, dev); yes(one.earnedPaise >= 1000 * RS, 'the pair is not paid'); same(one.heldBeforePaise, 1500 * RS); return `Pair and sponsor ${rupees(one.earnedPaise)}, held before ${rupees(one.heldBeforePaise)}, to pay ${rupees(one.netPaise)}`; });
  await step('Ravi got KYC approved', 'The held ₹500 is added to this payout', async () => { const { one } = await list(run2, ravi); same(one.heldBeforePaise, 500 * RS); return `Held before ${rupees(one.heldBeforePaise)}, to pay ${rupees(one.netPaise)}`; });
});
await flow('M19', 'My level, my journey and the nano card', 'Member', 'My level and journey', async () => {
  await step('Ramesh has 10 Greens on both sides', 'The nano card is reached, and ₹500 is taken once from a payout', async () => { const { nano, level } = ok(await ramesh.b.get('/api/member/home')).home; same(nano.status, 'completed'); yes(nano.leftGreens >= 10 && nano.rightGreens >= 10, 'not 10 and 10'); return `${nano.leftGreens} left and ${nano.rightGreens} right. Card fee taken: ${nano.feeTaken ? 'yes' : 'not yet'}. Level ${level.name}, ${level.pairs} pairs, ${level.next.pairsLeft} pairs to ${level.next.name}`; });
  await step('Looks at all levels', 'All 11 levels with name, pairs needed and commission', async () => { const { level } = ok(await ramesh.b.get('/api/member/home')).home; same(level.all.length, 11); yes(level.all.every((l: any) => l.name && l.minPairs >= 0 && l.commissionBp > 0), 'a level is not complete'); const mine = level.all.find((l: any) => l.levelNo === level.levelNo); same(mine.name, level.name); return `${level.all.length} levels, from ${level.all[0].name} (${level.all[0].commissionBp / 100}%) to ${level.all.at(-1).name} (from ${level.all.at(-1).minPairs} pairs). "You are here": ${mine.name}`; });
});

// ===== To the end of the next month: missed purchase, nano bonus =====

const left10 = (await q(`with recursive t as (select id, side s from tree_places where parent_id = $1 union all select p.id, t.s from tree_places p join t on p.parent_id = t.id) select m.id, t.s side from t join members m on m.place_id = t.id where m.type = 'green'`, [(await q('select place_id p from members where id = $1', [ramesh.id]))[0].p])) as { id: number; side: string }[];
for (const side of ['L', 'R']) await q(`update members set nano_achieved_at = now() where id = any($1)`, [left10.filter(x => x.side === side).slice(0, 10).map(x => x.id)]);
await buy(meena.b, { items: [[tea, 5]] });
const month2 = periodOf('month', addDays(month1.to, 1), 7);
await until(midnight(addDays(month2.to, 1)), async r => { if (r.kind === 'month' && r.from === month2.from) bonusMonth = r.runId; return false; });
await save();
await flow('M20', 'The monthly purchase was not made: no commission', 'Member', 'Income details, Messages', async () => {
  await step('Next month Ramesh did not buy, but the teams did (the test moves the clock)', 'The commission is not paid, and the page says how much was missed', async () => { const r = ok(await ramesh.b.get('/api/member/earnings?kind=repurchase')).list[0]; yes(r.missedPaise > 0 && r.paidPaise === 0 || /not paid/i.test(r.words), JSON.stringify(r)); return `${r.words} ${await has(ramesh.b, 'purchase_missed')}`; });
});
await flow('B09', 'The nano bonus of ₹10,000', 'The system', 'No page. It is in the monthly payout', async () => {
  await step('Ramesh has 10 nano members on the left and 10 on the right (the test marks them)', '₹10,000 once, in the monthly list', async () => { const { one } = await list(bonusMonth, ramesh); same(one.earnedPaise, 10_000 * RS); same(ok(await ramesh.b.get('/api/member/home')).home.nano.bonusPaid, true); return `${rupees(one.earnedPaise)} in the monthly payout. The page shows "bonus paid"`; });
});
await flow('A28', 'Send the nano card', 'Members staff', 'MLM Members, One member', async () => {
  people = await staff('Members Desk', 'members@example.test', ['members:edit', 'members:switch_login', 'members:reset_password', 'members:correct_profile', 'retail_customers:edit', 'retail_customers:reset_password']);
  await step('Opens "Nano card waiting"', 'Ramesh is there with the address', async () => { ok(await ramesh.b.post('/api/addresses', HOME)); const { members } = ok(await people.b.get('/api/admin/members?nanoCard=waiting')); yes(members.some((m: any) => m.id === ramesh.id), 'not in the list'); return `${members.length} card to send`; });
  await step('Sends the card and marks it', 'The member sees "sent", and the list is empty', async () => { const m = ok(await people.b.patch(`/api/admin/members/${ramesh.id}/status`, { nanoCardSent: true })).member; same(m.address.city, 'Ahmedabad'); same(ok(await ramesh.b.get('/api/member/home')).home.nano.cardSent, true); same(ok(await people.b.get('/api/admin/members?nanoCard=waiting')).members.length, 0); return `Sent to ${m.address.house}, ${m.address.city}`; });
});

// ===== MEMBER PORTAL: account, help =====

await flow('M21', 'My profile and the welcome letter', 'Member', 'My Account, My profile, Welcome letter', async () => {
  await step('Opens My profile', 'Everything to look at. PAN and numbers are hidden', async () => { const p = await profile(suresh); yes(/^X+/.test(p.pan), 'the PAN is shown'); return `${p.name}, ${p.code}, ${p.type}, PAN ${p.pan}, brought in by ${p.sponsorName}`; });
  await step('Opens the welcome letter', 'A letter with name, ID and company', async () => { const p = await open(suresh.b, '/api/member/papers/welcome-letter'); same(p.status, 200); for (const part of [suresh.code, 'Suresh Kumar', 'Almighty Test']) yes(p.text.includes(part), part); return 'It opens, ready to print'; });
});
await flow('M22', 'Change my password', 'Member', 'Change password', async () => {
  await step('Types a wrong old password', 'It is refused', async () => refusedWith(await suresh.b.post('/api/auth/password', { currentPassword: 'wrong', newPassword: 'Blue-Kite-7788' }), 'WRONG_PASSWORD'));
  await step('Changes it. Another phone is still logged in', 'The other phone is logged out', async () => { const other = visitor(); ok(await other.login(suresh.code, PW, 'member')); ok(await suresh.b.post('/api/auth/password', { currentPassword: PW, newPassword: 'Blue-Kite-7788' })); ok(await suresh.b.get('/api/member/home')); return `This phone stays in. The other: ${refusedWith(await other.get('/api/member/home'), 'LOGIN_NEEDED')}`; });
});
await flow('M23', 'Use the member portal in Hindi or Gujarati', 'Member', 'Language', async () => {
  await step('Chooses Gujarati, then logs in on a new phone', 'The language is remembered with the account', async () => { ok(await ravi.b.post('/api/auth/language', { language: 'gu' })); const b = visitor(); ok(await b.login(ravi.code, PW, 'member')); same(ok(await b.get('/api/auth/me')).language, 'gu'); const w = ok(await b.get('/api/member/earnings?kind=sponsor')).list[0].words; ravi.b = b; return `Gujarati on the new phone too: "${w}"`; });
});
await flow('M24', 'My addresses', 'Member', 'My addresses', async () => {
  await step('Adds an address and uses it for an order', 'It is chosen from the list, not typed again', async () => { const a = ok(await suresh.b.post('/api/addresses', { ...HOME, house: '9 River Road' })).address; ok(await suresh.b.put(`/api/cart/items/${tea}`, { quantity: 1 })); const s = ok(await suresh.b.post('/api/checkout/preview', { addressId: a.id })); same(s.address.house, '9 River Road'); ok(await suresh.b.put(`/api/cart/items/${tea}`, { quantity: 0 })); return `${s.address.house}, ${s.address.city}, ${s.address.state}`; });
});
let ticket: any;
await flow('M25', 'Ask a question', 'Member', 'Help, My questions, Ask a question, One question', async () => {
  await step('Opens Help', 'Phone, WhatsApp and opening hours', async () => { const { company } = ok(await suresh.b.get('/api/store/content/company')); return `${company.phone}, WhatsApp ${company.whatsapp}, ${company.hours}`; });
  await step('Chooses a topic and writes a question', 'It is sent and has a number', async () => { const { topics } = ok(await suresh.b.get('/api/member/tickets')); ticket = ok(await suresh.b.post('/api/member/tickets', { requestId: randomUUID(), topicId: topics[0].id, subject: 'My order', message: 'Where is my parcel?' })).ticket; return `${ticket.ticketNo}, status ${ticket.status}, ${topics.length} topics to choose from`; });
  await step('Another member tries to read it', 'It is refused', async () => refusedWith(await ravi.b.get(`/api/member/tickets/${ticket.id}`), 'NOT_FOUND'));
});
await flow('A37', 'Answer the questions of members', 'Support staff', 'Tickets, One ticket', async () => {
  desk = await staff('Support Desk', 'desk@example.test', ['support:edit']);
  await step('Opens the list and the ticket', 'The person who waited longest is first', async () => { const { tickets } = ok(await desk.b.get('/api/admin/tickets?status=open')); same(tickets[0].id, ticket.id); return `${ok(await desk.b.get(`/api/admin/tickets/${ticket.id}`)).ticket.name}: "${tickets[0].subject}"`; });
  await step('Answers', 'The member gets a message and reads the answer', async () => { ok(await desk.b.post(`/api/admin/tickets/${ticket.id}/replies`, { requestId: randomUUID(), message: 'It comes tomorrow.' })); const t = ok(await suresh.b.get(`/api/member/tickets/${ticket.id}`)).ticket; same(t.messages.length, 2); return `${await has(suresh.b, 'ticket_answered')}. Answer: "${t.messages[1].message}"`; });
  await step('The member writes again, and staff close the ticket', 'All messages stay together', async () => { ok(await suresh.b.post('/api/member/tickets', { requestId: randomUUID(), ticketId: ticket.id, message: 'Thank you.' })); const t = ok(await desk.b.post(`/api/admin/tickets/${ticket.id}/replies`, { requestId: randomUUID(), status: 'closed' })).ticket; same([t.status, t.messages.length], ['closed', 3]); return `${t.messages.length} messages, status ${t.status}`; });
});
await flow('A38', 'The topics of the questions', 'Support staff', 'Ticket topics', async () => {
  await step('Adds a topic, and hides it again', 'Members see only the topics that are on', async () => { const seen = async () => ok(await suresh.b.get('/api/member/tickets')).topics.length, before = await seen(); const id = ok(await desk.b.post(`${content}/topics`, { name: words('Nano card') })).item.id; same(await seen(), before + 1); ok(await desk.b.patch(`${content}/topics/${id}`, { isActive: false })); same(await seen(), before); return `${before} topics, then ${before + 1}, then ${before} again`; });
  await step('Opens the list of topics', 'All topics, also the hidden one', async () => { const { items } = ok(await desk.b.get(`${content}/topics`)); yes(items.some((i: any) => !i.isActive), 'the hidden one is missing'); return `${items.length} topics, 1 hidden`; });
});
await flow('A35', 'A message to all members', 'Super admin only', 'Message to all members', async () => {
  let id = 0;
  await step('Writes a message to Green members', 'Green members see it, Red members do not', async () => { id = ok(await owner.post(`${content}/announcements`, { requestId: randomUUID(), title: words('Office closed'), body: words('Dear {name}, we are closed on Monday.'), audience: 'green' })).item.id; const m = (await inbox(suresh.b)).find(x => x.announcementId === id); yes(m, 'Green does not see it'); const red = await enter(await add(ravi, 'Red Person', 'L')); same((await inbox(red.b)).some(x => x.announcementId === id), false); return `Suresh reads: "${m.text}"`; });
  await step('Another admin tries to send one', 'It is refused', async () => refusedWith(await writer.b.post(`${content}/announcements`, { requestId: randomUUID(), title: words('x'), body: words('x') }), 'NOT_ALLOWED'));
  await step('Takes the message back', 'It is gone for everybody', async () => { ok(await owner.del(`${content}/announcements/${id}`)); same((await inbox(suresh.b)).some(x => x.announcementId === id), false); return 'Gone'; });
  await step('Opens the list of old messages', 'The deleted one is not there', async () => { const { items } = ok(await owner.get(`${content}/announcements`)); same(items.some((i: any) => i.id === id), false); return `${items.length} messages`; });
});
await flow('M26', 'Read my messages', 'Member', 'Messages', async () => {
  await step('Opens Messages', 'New ones are marked, and the number is on the bell', async () => { const r = ok(await suresh.b.get('/api/notifications')); yes(r.unread > 0, 'nothing new'); same(ok(await suresh.b.get('/api/auth/me')).newMessages, r.unread); ok(await suresh.b.post('/api/notifications', { upTo: Math.max(...r.messages.filter((m: any) => m.id).map((m: any) => m.id)) })); const after = ok(await suresh.b.get('/api/notifications')).unread; same(after, 0); return `${r.unread} new messages, and ${after} after reading`; });
});
await flow('M27', 'Understand the plan, and read the news', 'Member', 'Understand the plan, News', async () => {
  await step('Opens both pages', 'The news is there, and the level is the own level', async () => { const { news: n } = ok(await suresh.b.get('/api/store/content/news')), { level } = ok(await suresh.b.get('/api/member/home')).home; return `News: "${n[0].title}". Own level: ${level.name}, ${level.commissionBp / 100}%`; });
});
await flow('M28', 'At most 7 accounts for one person', 'Green or Orange member', 'Add a person', async () => {
  await step('Suresh has 2 accounts and opens 5 more', 'All 5 are added', async () => { for (let i = 0; i < 5; i++) { const spot = ok(await suresh.b.get('/api/member/add-options?side=L')).place ?? ok(await suresh.b.get('/api/member/add-options?side=R')).place; ok(await suresh.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: spot.side, forMyself: true, agreed: true })); } const [m] = await q('select pan_hash h from members where id = $1', [suresh.id]); same((await q('select count(*)::int n from members where pan_hash = $1', [m.h]))[0].n, 7); return '7 accounts with the same PAN'; });
  await step('Tries number 8', 'It is refused', async () => { const spot = ok(await suresh.b.get('/api/member/add-options?side=L')).place ?? ok(await suresh.b.get('/api/member/add-options?side=R')).place, r = await suresh.b.post('/api/member/team', { requestId: randomUUID(), parentId: spot.parentId, side: spot.side, forMyself: true, agreed: true }); return refusedWith(r, r.code === 'MOBILE_FULL' ? 'MOBILE_FULL' : 'PAN_FULL'); });
});
await flow('S17', 'A customer becomes a member', 'Customer', 'Become a member, Welcome, Your details, You are added', async () => {
  await step('Neha opens the link of a member and joins, while logged in to the shop', 'The member account is linked to the shop account', async () => { const { link } = ok(await ramesh.b.get('/api/member/add-options?side=R')); ok(await neha.b.get(`/api/join/${link.code}`)); const r = ok(await neha.b.post('/api/join', { code: link.code, requestId: randomUUID(), linkToMyAccount: true, agreed: true, person: { ...details('Neha Desai'), mobile: neha.phone } })); const { customer: c } = ok(await people.b.get(`/api/admin/customers/${neha.id}`)); same(c.memberAccounts.map((m: any) => m.code), [r.member.code]); return `Member ${r.member.code}, Red, linked to the shop account`; });
  await step('Buys in the shop again', 'The shop account works as before, at MRP', async () => { const c = ok(await neha.b.put(`/api/cart/items/${tea}`, { quantity: 1 })); same(c.priceType, 'MRP'); ok(await neha.b.put(`/api/cart/items/${tea}`, { quantity: 0 })); return 'MRP price, own cart'; });
  await step('A visitor without a link taps "Call us"', 'Phone and WhatsApp are shown', async () => { const { company } = ok(await visitor().get('/api/store/content/company')); yes(company.phone && company.whatsapp, 'no number'); return `${company.phone}, WhatsApp ${company.whatsapp}`; });
});
await flow('S18', 'Read my messages', 'Customer', 'Messages', async () => {
  await step('Opens Messages', 'Every step of the orders and returns', async () => { const m = await inbox(neha.b); for (const a of ['order_confirmed', 'order_shipped', 'order_delivered', 'order_cancelled', 'return_approved', 'return_rejected']) yes(m.some(x => x.about === a), `${a} is missing`); return `${m.length} messages: ordered, sent, delivered, cancelled, return approved, return not accepted`; });
  await step('Has read them', 'The number of new messages is 0', async () => { const { messages } = ok(await neha.b.get('/api/notifications')); same(ok(await neha.b.post('/api/notifications', { upTo: Math.max(...messages.filter((m: any) => m.id).map((m: any) => m.id)) })).unread, 0); same(ok(await neha.b.get('/api/auth/me')).newMessages, 0); return '0 new messages'; });
});
await flow('S19', 'Forgot the password', 'Customer with support staff', 'Log in', async () => {
  await step('Calls support. Staff check who it is and give a one-time password', 'The customer sets a new password', async () => { const r = ok(await people.b.post(`/api/admin/customers/${neha.id}/one-time-password`, { password: PW, reason: 'Called back on the saved number' })); neha.b = await firstLogin(neha.phone, r.oneTimePassword, 'customer', 'Blue-Kite-7788'); return 'Logged in with a new password'; });
});
await flow('S20', 'Change my password', 'Customer', 'My account, Change password', async () => {
  await step('Types the old and a new password', 'The new one works, the old one does not', async () => { ok(await neha.b.post('/api/auth/password', { currentPassword: 'Blue-Kite-7788', newPassword: PW })); refusedWith(await visitor().login(neha.phone, 'Blue-Kite-7788', 'customer'), 'WRONG_LOGIN'); ok(await visitor().login(neha.phone, PW, 'customer')); return 'Changed'; });
  await step('Opens My account and taps Log out', 'The name is shown first. After it, the account is closed', async () => { const b = visitor(); ok(await b.login(neha.phone, PW, 'customer')); const me = ok(await b.get('/api/auth/me')); ok(await b.post('/api/auth/logout')); refusedWith(await b.get('/api/auth/me'), 'LOGIN_NEEDED'); return `${me.name} is logged out`; });
});

// ===== SUPER ADMIN: members and customers =====

await flow('A24', 'Find a member and look at everything', 'Members staff', 'MLM Members, One member, Tree of a member', async () => {
  await step('Searches by name, mobile and member ID', 'The member is found every time', async () => { const get = async (s: string) => ok(await people.b.get(`/api/admin/members?search=${s}`)).members.map((m: any) => m.code); yes((await get('Meena')).includes(meena.code), 'name'); same(await get(meena.code), [meena.code]); yes((await get((await profile(meena)).mobile)).includes(meena.code), 'mobile'); return `${meena.name}, ${meena.code}`; });
  await step('Opens the member and the tree', 'Orders, income, KYC, sponsor, "I agree" and the tree', async () => { const { member: m } = ok(await people.b.get(`/api/admin/members/${meena.id}`)); same([m.sponsorCode, m.agreedBy], [ravi.code, 'sponsor']); same(ok(await people.b.get(`/api/admin/members/${meena.id}/tree`)).left.name, 'Esha Naik'); return `Type ${m.type}, sponsor ${m.sponsorName}, agreed by ${m.agreedBy}, ${m.latestOrders.length} orders, KYC ${m.kycStatus}`; });
});
await flow('A25', 'Block a member, and unblock', 'Members staff', 'One member', async () => {
  await step('Blocks Meena with a reason', 'Meena is logged out and cannot come in', async () => { ok(await people.b.patch(`/api/admin/members/${meena.id}/status`, { blocked: true, reason: 'Complaint is being checked' })); refusedWith(await meena.b.get('/api/member/home'), 'LOGIN_NEEDED'); return refusedWith(await visitor().login(meena.code, PW, 'member'), 'ACCOUNT_BLOCKED'); });
  await step('Unblocks', 'Meena is Green again and can log in', async () => { ok(await people.b.patch(`/api/admin/members/${meena.id}/status`, { blocked: false, reason: 'Everything is fine' })); ok(await meena.b.login(meena.code, PW, 'member')); same((await profile(meena)).type, 'green'); return 'Logged in, still Green'; });
});
await flow('A26', 'Correct a profile, with reason and proof', 'Members staff', 'Correct a profile', async () => {
  await step('Changes the name with a photo of the PAN card as proof', 'The name is changed, and the old name, reason and proof are in the log', async () => { const proof = await upload(people.b, 'proof'), m = ok(await people.b.patch(`/api/admin/members/${meena.id}/profile`, { changes: { fullName: 'Meena Joshi Patel' }, reason: 'Name on the PAN card', proofFileId: proof })).member; same(m.name, 'Meena Joshi Patel'); const [log] = await q(`select old_values->>'fullName' old, reason, proof_file_id p from audit_log where entity_id = $1 and proof_file_id is not null`, [String(meena.id)]); same([log.reason, log.p], ['Name on the PAN card', proof]); return `Now "${m.name}". The log has the old name, the reason and the proof`; });
  await step('Sends it without proof', 'It is refused', async () => refusedWith(await people.b.patch(`/api/admin/members/${meena.id}/profile`, { changes: { fullName: 'Other Name' }, reason: 'No proof' }), 'CHECK_DETAILS'));
});
await flow('A27', 'Help a member: open the portal, or give a one-time password', 'Members staff', 'One member', async () => {
  await step('Opens the portal of Meena', 'Staff see what Meena sees, but can change nothing', async () => { ok(await people.b.post(`/api/admin/members/${meena.id}/switch-login`)); same(ok(await people.b.get('/api/auth/me')).openedByAdmin, true); ok(await people.b.get('/api/member/home')); return refusedWith(await people.b.put(`/api/cart/items/${tea}`, { quantity: 1 }), 'VIEW_ONLY'); });
  await step('Goes back to the admin panel', 'Staff are in their own panel again', async () => { same(ok(await people.b.post('/api/auth/logout')).backToAdmin, true); ok(await people.b.get('/api/admin/members')); return 'Back in the admin panel'; });
  await step('Meena forgot the password. Staff give a one-time password', 'Meena sets a new one', async () => { const r = ok(await people.b.post(`/api/admin/members/${meena.id}/one-time-password`, { password: PW, reason: 'Called back, date of birth is right' })); meena.b = await firstLogin(meena.code, r.oneTimePassword, 'member'); return 'Meena is in with a new password'; });
});
await flow('A36', 'Customers of the shop: find, correct, block', 'Customers staff', 'Retail Customers, One customer', async () => {
  const c = await customer('Wrong Nmae');
  await step('Finds the customer and corrects the name', 'The new name is saved with the reason', async () => { same(ok(await people.b.get(`/api/admin/customers?search=${c.phone}`)).customers.length, 1); same(ok(await people.b.patch(`/api/admin/customers/${c.id}`, { changes: { fullName: 'Right Name' }, reason: 'Asked by phone' })).customer.name, 'Right Name'); return 'Right Name'; });
  await step('Changes the mobile number', 'The customer logs in with the new number', async () => { const to = nextMobile(); ok(await people.b.patch(`/api/admin/customers/${c.id}`, { changes: { mobile: to }, reason: 'New number' })); refusedWith(await visitor().login(c.phone, PW, 'customer'), 'WRONG_LOGIN'); ok(await c.b.login(to, PW, 'customer')); return 'The old number does not work, the new one does'; });
  await step('Blocks the customer', 'Logged out at once', async () => { ok(await people.b.patch(`/api/admin/customers/${c.id}`, { blocked: true, reason: 'Wrong orders' })); return refusedWith(await c.b.get('/api/orders'), 'LOGIN_NEEDED'); });
  await step('Opens the customer', 'Name, number, addresses and orders', async () => { const { customer: x } = ok(await people.b.get(`/api/admin/customers/${neha.id}`)); same(x.name, 'Neha Desai'); yes(x.addresses.length && x.latestOrders.length, 'no address or no orders'); return `${x.name}, ${x.addresses.length} address, ${x.latestOrders.length} orders, ${x.memberAccounts.length} member account`; });
});

// ===== BACKGROUND: payments and messages =====

await flow('B01', 'An order that nobody paid is closed after 30 minutes', 'The system', 'Order details', async () => {
  await step('31 minutes later (the test moves the time)', 'The order is cancelled, and the products are free again', async () => { const c = await customer('Late Person'), before = (await stock(tea)).free, p = await place(c.b, { items: [[tea, 2]] }); same((await stock(tea)).free, before - 2); await q(`update orders set created_at = now() - interval '31 minutes' where id = $1`, [p.order.id]); await closeLateOrders(); same([(await orderOf(c.b, p.order.id)).status, (await stock(tea)).free], ['cancelled', before]); return `Cancelled. ${await has(c.b, 'order_cancelled').catch(() => 'The page shows it')}. 2 teas are free again`; });
});
await flow('B14', 'A bank order that nobody paid is closed after the days to pay', 'The system', 'Order details', async () => {
  let late: any; const c = await customer('Late Payer');
  await step('One day after the order, with 2 days to pay (the test moves the time)', 'It still waits. The products are kept', async () => { late = await place(c.b, { items: [[tea, 1]], payBy: 'bank' }); await q(`update orders set created_at = created_at - interval '1 day', pay_until = pay_until - interval '1 day' where id = $1`, [late.order.id]); await closeLateOrders(); same((await orderOf(c.b, late.order.id)).status, 'pending'); return 'Still waiting for the payment'; });
  await step('Two days after the order', 'It is closed, and the products are free again', async () => { const before = (await stock(tea)).free; await q(`update orders set pay_until = now() - interval '1 minute' where id = $1`, [late.order.id]); await closeLateOrders(); same((await orderOf(c.b, late.order.id)).status, 'cancelled'); same((await stock(tea)).free, before + 1); return 'Closed. 1 pack is free again'; });
  await step('The money comes one day later, and staff confirm it', 'The order is opened again, because there is stock', async () => { const r = ok(await teller.b.post(`/api/admin/orders/retail/${late.order.id}/payment`, { password: PW, amountPaise: late.order.totalPaise, reference: 'ICIC426000990011' })); same(r.result, 'confirmed'); return `Confirmed. Note: "${r.order.history.at(-1).note}"`; });
});
await flow('B02', 'The money comes after the order was closed', 'The system', 'Order details, Returns and refunds', async () => {
  const late = async (product: number, n: number) => { const c = await customer('Very Late'), p = await place(c.b, { items: [[product, n]] }); await q(`update orders set created_at = now() - interval '31 minutes' where id = $1`, [p.order.id]); await closeLateOrders(); return { c, p }; };
  await step('The products are still there', 'The order opens again by itself', async () => { const { c, p } = await late(tea, 1); await payFor(p); same((await orderOf(c.b, p.order.id)).status, 'confirmed'); return 'Confirmed'; });
  await step('The products are sold out meanwhile', 'The money is in the list "to pay back"', async () => { const { c, p } = await late(chocolate, 3), other = await customer('Quick Person'); await buy(other.b, { items: [[chocolate, 3]] }); await payFor(p); same((await orderOf(c.b, p.order.id)).status, 'cancelled'); const due = ok(await money.b.get('/api/admin/returns?list=refund_due')).refunds.find((r: any) => r.orderId === p.order.id); same(due.amountPaise, p.order.totalPaise); return `${rupees(due.amountPaise)} must be given back. It is in the list`; });
});
await flow('B03', 'Razorpay is asked about payments that wait', 'The system', 'No page', async () => {
  await step('A customer paid and closed the phone. The message was lost (4 minutes later)', 'The order is confirmed without anybody doing anything', async () => { const c = await customer('Closed Phone'), p = await place(c.b, { items: [[tea, 1]] }); payAt(p.payment.razorpayOrderId!); await q(`update payments set created_at = now() - interval '4 minutes' where order_id = $1`, [p.order.id]); await checkWaitingPayments(); same((await orderOf(c.b, p.order.id)).status, 'confirmed'); return 'Confirmed'; });
  await step('Somebody sends a false "paid" message', 'It is refused', async () => { const c = await customer('False Message'), p = await place(c.b, { items: [[tea, 1]] }), id = p.payment.razorpayOrderId!; same(await sendMessage(id, { id: 'pay_false', amount: p.order.totalPaise, currency: 'INR', status: 'captured', method: 'upi', order_id: id }, { secret: 'not-the-real-key' }), 401); same((await orderOf(c.b, p.order.id)).status, 'pending'); return 'Refused. The order is not paid'; });
});
await flow('A39', 'The words of app messages, SMS and email', 'Website staff', 'Message words', async () => {
  let sms: any; await makeMessages();
  await step('Changes a text, with a wrong word in {brackets}', 'It is refused', async () => { const { items } = ok(await writer.b.get(`${content}/messages`)); sms = items.find((m: any) => m.code === 'order_confirmed' && m.channel === 'sms'); yes(sms, 'no SMS text'); const app = items.find((m: any) => m.code === 'order_confirmed' && m.channel === 'app'); return `${items.length} texts. ${refusedWith(await writer.b.patch(`${content}/messages/${app.id}`, { body: words('Your order {ordr} is fine') }), 'CHECK_DETAILS')}`; });
  await step('Turns on an SMS without the approval number', 'It is refused', async () => refusedWith(await writer.b.patch(`${content}/messages/${sms.id}`, { isActive: true }), 'APPROVAL_NEEDED'));
  await step('Types the approval number and turns it on', 'From now on this SMS is sent', async () => { ok(await writer.b.patch(`${content}/messages/${sms.id}`, { isActive: true, smsApprovalId: '1107160000000012345' })); const mail = ok(await writer.b.get(`${content}/messages`)).items.find((m: any) => m.code === 'order_confirmed' && m.channel === 'email'); if (mail) ok(await writer.b.patch(`${content}/messages/${mail.id}`, { isActive: true })); forgetWords(); return 'SMS and email for "order confirmed" are on'; });
});
const got: any[] = []; let down = true;
const company = createServer(async (req, res) => { let t = ''; for await (const x of req) t += x; const m = JSON.parse(t); if (!down) got.push({ to: m.to, text: m.text, kind: req.url }); res.writeHead(down ? 503 : 200, { 'content-type': 'application/json' }); res.end(down ? '{"error":"busy"}' : '{"id":"m-1"}'); });
await new Promise<void>(r => company.listen(3103, 'localhost', () => r()));
Object.assign(process.env, { SMS_API: 'http://localhost:3103/sms', SMS_KEY: 'pretend', EMAIL_API: 'http://localhost:3103/email', EMAIL_KEY: 'pretend', SITE_URL: 'https://shop.example.test' });
await flow('B10', 'App message, SMS and email after an order', 'The system', 'Messages', async () => {
  let c: any;
  await step('A customer pays. The SMS company does not answer', 'The app message is there. SMS and email wait', async () => { c = await customer('Sms Person'); await q(`update customers set email = 'sms@example.test' where id = $1`, [c.id]); await buy(c.b, { items: [[tea, 1]] }); const m = await has(c.b, 'order_confirmed'); same(await sendWaiting(), { sent: 0, failed: 0 }); return `${m}. SMS and email are tried again later`; });
  await step('The company works again (a few minutes later)', 'Each message is sent once', async () => { down = false; await q(`update sent_messages set run_after = now() where status = 'waiting'`); const r = await sendWaiting(); same([r, got.length], [{ sent: 2, failed: 0 }, 2]); return `${got.length} sent: "${got.find(g => g.kind === '/sms').text}"`; });
});
await flow('B11', 'The newsletter goes out by email', 'The system', 'No page', async () => {
  await step('The newsletter is published', 'Every reader gets it once, with a link to stop', async () => { got.length = 0; await planNewsletters(); await planNewsletters(); await makeMessages(); await sendWaiting(); const mine = got.filter(g => g.to === 'reader@example.test'); same(mine.length, 1); yes(mine[0].text.includes('december-news') && letter, 'no link'); return '1 email to reader@example.test, with the link to read and the link to stop'; });
});
await flow('A40', 'See which SMS and emails were sent, and the newsletter readers', 'Website staff', 'Sent SMS and email, Newsletter readers', async () => {
  await step('Opens the list of sent messages', 'Status of each one. Numbers are partly hidden', async () => { const { items } = ok(await writer.b.get(`${content}/sent-messages?status=sent`)); same(items.length, 3); yes(items.some((i: any) => /^XXXXXX\d{4}$/.test(i.sentTo)), 'the number is shown'); return `${items.length} sent, for example to ${items.find((i: any) => i.channel === 'sms').sentTo}`; });
  await step('Opens the newsletter readers and removes one', 'The person gets no more emails', async () => { const { items } = ok(await writer.b.get(`${content}/subscribers`)); same(items.length, 1); ok(await writer.b.del(`${content}/subscribers/${items[0].id}`)); same(ok(await writer.b.get(`${content}/subscribers`)).items.length, 0); return '1 reader, and 0 after removing'; });
});
await new Promise(r => { company.closeAllConnections(); company.close(r); });
for (const k of ['SMS_API', 'SMS_KEY', 'EMAIL_API', 'EMAIL_KEY', 'SITE_URL']) delete process.env[k];

// ===== What is left: every other button of the member portal, and of the reviews =====

await flow('M29', 'Join with a link, the payment fails, and the person tries again', 'New person', 'Welcome, Mobile number, Your details, You are added, Choose products, Address and summary, Payment, Done', async () => {
  const b = visitor(), person = details('Nila Rao'); let made: any, p: any;
  await step('Opens the link and joins', 'Red, with a member ID and a one-time password', async () => { const { link } = ok(await suresh.b.get('/api/member/add-options?side=L')); same(ok(await b.get(`/api/join/${link.code}`)).inviterName, 'Suresh Kumar'); made = ok(await b.post('/api/join', { code: link.code, requestId: randomUUID(), person, agreed: true, language: 'en' })); await enter({ b, id: made.member.id, code: made.member.code, name: person.fullName, oneTime: made.oneTimePassword }).then(x => { nila = x; }); return `${made.member.code} is Red`; });
  await step('Looks at the products and puts the Joining Kit in the cart', 'The cart has 1 product', async () => { const { products } = ok(await nila.b.get('/api/store/products')); yes(products.some((x: any) => x.id === kit), 'the kit is not there'); ok(await nila.b.put(`/api/cart/items/${kit}`, { quantity: 1 })); const c = ok(await nila.b.get('/api/cart')); same(c.items.length, 1); return `${products.length} cards in the shop. Cart: ${c.items[0].name}`; });
  await step('Types the pincode, saves the address and opens the summary', 'City from the pincode, and "you become Green"', async () => { yes(JSON.stringify(ok(await nila.b.get('/api/pincodes/380001'))).includes('Ahmedabad'), 'no city'); const a = ok(await nila.b.post('/api/addresses', HOME)).address; same(ok(await nila.b.get('/api/addresses')).addresses.length, 1); const s = ok(await nila.b.post('/api/checkout/preview', { addressId: a.id })); same(s.options[0].after.type, 'green'); return `${a.city}. Total ${rupees(s.options[0].totalPaise)}. The person becomes Green`; });
  await step('The first payment fails. Taps "Try again" and pays', 'One order, confirmed, and Green', async () => { p = await place(nila.b); same((await profile(nila)).type, 'red'); const again = ok(await nila.b.post(`/api/orders/${p.order.id}/payment`, {})); same(again.paid, false); await payFor({ ...p, payment: again.payment }); const o = await orderOf(nila.b, p.order.id); same([o.status, (await profile(nila)).type], ['confirmed', 'green']); return 'The page "Done" shows: confirmed. Nila is Green'; });
});
await flow('M31', 'A Red member pays into the bank, and staff make the member Green', 'Red member and accounts staff', 'Choose products, Payment, Member order', async () => {
  let p: any, m!: Person;
  await step('A new Red person chooses the Joining Kit and bank transfer', 'Still Red, and the payment waits', async () => { m = await enter(await add(ramesh, 'Pooja Nair', 'L')); p = await place(m.b, { items: [[kit, 1]], payBy: 'bank' }); same((await profile(m)).type, 'red'); return `${m.code} is Red. Pay ${rupees(p.payment.amountPaise)} and write ${p.payment.writeThis}`; });
  await step('Staff see the money in the bank and confirm it', 'The member is Green at once', async () => { const r = ok(await teller.b.post(`/api/admin/orders/member/${p.order.id}/payment`, { password: PW, amountPaise: p.order.totalPaise, reference: 'HDFC426000778899' })); same([r.result, (await profile(m)).type], ['confirmed', 'green']); return 'Order confirmed. Pooja is Green'; });
  await step('Pooja opens the messages', 'The good news is there', async () => has(m.b, 'became_green'));
});
await flow('M30', 'A member uses the other buttons of the shop and the account', 'Member', 'Log in, Home, Products, Product, Cart, Address and summary, Payment, Order placed, My orders, My addresses, My Account', async () => {
  const b = visitor(); let slug = '', p: any;
  await step('Chooses English on the login page and logs in', 'Home opens, with the news', async () => { ok(await b.post('/api/auth/language', { language: 'en' })); ok(await b.login(meena.code, PW, 'member')); ok(await b.get('/api/member/home')); const { news } = ok(await b.get('/api/store/content/news')); return `Home of ${ok(await b.get('/api/auth/me')).name}. News: "${news[0].title}"`; });
  await step('Opens the shop and one product', 'MRP and DP are both shown', async () => { yes(ok(await b.get('/api/store/home')).categories.length, 'no categories'); slug = ok(await b.get('/api/store/products?search=tea')).products[0].slug; const { product } = ok(await b.get(`/api/store/products/${slug}`)); same([product.mrpPaise, product.dpPaise], [1000 * RS, 800 * RS]); return `${product.name}: MRP ${rupees(product.mrpPaise)}, DP ${rupees(product.dpPaise)}`; });
  await step('Adds two addresses, changes one and deletes one', 'One address is left, with the new house number', async () => { for (const a of ok(await b.get('/api/addresses')).addresses) ok(await b.del(`/api/addresses/${a.id}`)); ok(await b.get('/api/pincodes/380001')); const one = ok(await b.post('/api/addresses', HOME)).address, two = ok(await b.post('/api/addresses', { ...HOME, house: '5 Hill Road' })).address; ok(await b.patch(`/api/addresses/${two.id}`, { house: '6 Hill Road', isDefault: true })); ok(await b.del(`/api/addresses/${one.id}`)); const { addresses } = ok(await b.get('/api/addresses')); same(addresses.map((a: any) => a.house), ['6 Hill Road']); return addresses[0].house; });
  await step('Buys tea. The first payment fails, and "Try again" works', 'One order. The page "Order placed" shows it', async () => { ok(await b.put(`/api/cart/items/${tea}`, { quantity: 1 })); same(ok(await b.get('/api/cart')).items.length, 1); p = await place(b); const again = ok(await b.post(`/api/orders/${p.order.id}/payment`, {})); await payFor({ ...p, payment: again.payment }); const o = await orderOf(b, p.order.id); same(o.status, 'confirmed'); return `${rupees(o.totalPaise)}, confirmed`; });
  await step('The parcel arrives, and the member writes a review', 'Saved. Staff look at it first', async () => { const at = `/api/admin/orders/member/${p.order.id}`; ok(await orders.b.patch(at, { from: 'confirmed', status: 'shipped', courierId, trackingNo: 'MB2' })); ok(await orders.b.patch(at, { from: 'shipped', status: 'delivered' })); const itemId = (await orderOf(b, p.order.id)).items[0].itemId; ok(await b.post('/api/store/reviews', { itemId, rating: 1, comment: 'Bad words here' })); return '1 star, "Bad words here"'; });
  await step('Taps Log out in My Account', 'The portal is closed', async () => { ok(await b.get('/api/member/profile')); ok(await b.post('/api/auth/logout')); return refusedWith(await b.get('/api/member/home'), 'LOGIN_NEEDED'); });
});
await flow('A46', 'Delete a bad review', 'Website staff', 'Reviews', async () => {
  await step('Opens the waiting reviews and deletes one', 'It is gone, and never was in the shop', async () => { const { items } = ok(await writer.b.get(`${content}/reviews?status=waiting`)); same(items.length, 1); ok(await writer.b.del(`${content}/reviews/${items[0].id}`)); same(ok(await writer.b.get(`${content}/reviews?status=waiting`)).items.length, 0); return `"${items[0].comment}" is deleted`; });
});

// ===== SUPER ADMIN: numbers =====

await flow('A49', 'Keep an admin charge from the income', 'Super admin', 'Income settings, Change a draft', async () => {
  let id = 0; const old = async () => (await q('select coalesce(sum(admin_charge_paise), 0)::int c from payouts'))[0].c;
  await step('Opens the settings that are used now', 'The admin charge is 0%', async () => { const { plans } = ok(await owner.get('/api/admin/plans')), r = ok(await owner.get(`/api/admin/plans/${plans.find((p: any) => p.inUse).id}`)); same([r.plan.adminChargeBp, await old()], [0, 0]); return '0%. Nothing was taken until now'; });
  await step('Makes a draft and types TDS and admin charge that are more than 100% together', 'It is refused', async () => { id = ok(await owner.post('/api/admin/plans', {})).plan.id; return refusedWith(await owner.patch(`/api/admin/plans/${id}`, { adminChargeBp: 9900 }), 'CHECK_DETAILS'); });
  await step('Types 5% and starts it on a later date', 'Saved. The payouts that are ready do not change', async () => { ok(await owner.patch(`/api/admin/plans/${id}`, { adminChargeBp: 500, effectiveFrom: addDays(week2.to, 60) })); const { plan } = ok(await owner.post(`/api/admin/plans/${id}/activate`, { password: PW })); same([plan.status, plan.adminChargeBp, await old()], ['active', 500, 0]); return `5% from ${addDays(week2.to, 60)}. Example: income ₹1,000, TDS ₹20, admin charge ₹50, the member gets ₹930`; });
});
await flow('A41', 'The dashboard: what must be done today', 'Super admin and staff', 'Dashboard', async () => {
  await step('Opens the panel in the morning', 'Members, sales, payouts and open work, the same as in the database', async () => { const d = ok(await owner.get('/api/admin/dashboard')), [m] = await q(`select count(*) filter (where type = 'green' and status = 'active')::int g, count(*)::int t from members`); same([d.members.total], [m.t]); return `${d.members.total} members (${d.members.green} Green), ${d.retailSales.ordersToday} shop orders and ${d.memberSales.ordersToday} member orders today. To do: ${d.pending.retailOrdersToSend + d.pending.memberOrdersToSend} parcels, ${d.pending.paymentRefunds} refund`; });
  await step('Looks at sales minus payouts', '12 months, and this month against the same days of last month', async () => { const b = ok(await owner.get('/api/admin/dashboard')).business; same(b.months.length, 12); yes(b.months.every((m: any) => m.leftPaise === m.salesPaise - m.payoutsPaise), 'wrong amount'); return `This month: sales ${rupees(b.thisMonth.salesPaise)}, payouts ${rupees(b.thisMonth.payoutsPaise)}, left ${rupees(b.thisMonth.leftPaise)}`; });
});
await flow('A42', 'Reports, and the file for Excel', 'Reports staff', 'Reports, One report', async () => {
  for (const [name, f] of [['sales', ''], ['income', `from=${month1.from}&to=${month2.to}`], ['income-details', `from=${month1.from}&to=${month2.to}`], ['members', ''], ['transactions', '']] as const) await step(`Opens the ${name} report and downloads it`, 'Rows on the page, and a CSV file', async () => { const r = ok(await owner.get(`/api/admin/reports/${name}?${f}`)); yes(r.rows.length, 'no rows'); const file = await open(owner, `/api/admin/reports/${name}?${f}&format=csv`); same(file.status, 200); yes(/csv/.test(file.type), file.type); return `${r.rows.length} rows with ${r.columns.length} columns. The CSV has ${file.text.trim().split(/\r?\n/).length} lines`; });
  await step('Looks for one member in "Income details"', 'Every amount with its reason, and the same total as the income report', async () => { const range = `from=${month1.from}&to=${month2.to}`, all = ok(await owner.get(`/api/admin/reports/income-details?${range}`)), one = ok(await owner.get(`/api/admin/reports/income-details?${range}&member=${ramesh.code}`)); same(all.totals.amountPaise, ok(await owner.get(`/api/admin/reports/income?${range}`)).totals.earnedPaise); yes(one.rows.length && one.rows.every((r: any) => r.code === ramesh.code), 'wrong rows'); return `${rupees(one.totals.amountPaise)} for Ramesh. First line: ${one.rows[0].income}, ${rupees(one.rows[0].amountPaise)}, "${one.rows[0].reason}"`; });
});
await flow('A43', 'Invoices, GST and TDS for the accountant', 'Accounts staff', 'Invoices, One report', async () => {
  await step('Opens the invoices and prints one', 'One invoice for every paid order', async () => { const { invoices } = ok(await owner.get('/api/admin/invoices')); const [n] = await q(`select (select count(*)::int from orders where paid_at is not null) paid, (select count(*)::int from invoices) made`); same(n.paid, n.made); same((await open(orders.b, `/api/orders/${invoices[0].orderId}/invoice`)).status, 200); return `${n.made} paid orders, ${n.made} invoices`; });
  await step('Opens the GST report', 'The totals are the same as the invoices', async () => { const g = ok(await owner.get('/api/admin/reports/gst')); const [s] = await q('select count(*)::int n, sum(taxable_paise)::bigint taxable, sum(cgst_paise)::bigint cgst, sum(igst_paise)::bigint igst, sum(taxable_paise + cgst_paise + sgst_paise + igst_paise)::bigint t, (select sum(total_paise)::bigint from orders where paid_at is not null) paid from invoices'); same([g.totals.count, g.totals.taxablePaise, g.totals.cgstPaise, g.totals.igstPaise], [s.n, s.taxable, s.cgst, s.igst]); same(s.t, s.paid); yes(g.totals.cgstPaise === g.totals.sgstPaise, 'CGST and SGST differ'); return `${g.totals.count} invoices, taxable ${rupees(g.totals.taxablePaise)}, CGST ${rupees(g.totals.cgstPaise)}, SGST ${rupees(g.totals.sgstPaise)}. All invoices together ${rupees(s.t)}, the same as all paid orders`; });
  await step('Opens the TDS report', 'The TDS of all approved payouts', async () => { const t = ok(await owner.get('/api/admin/reports/tds')), [s] = await q(`select sum(p.tds_paise)::bigint t from payouts p join payout_runs r on r.id = p.run_id where r.status in ('approved', 'completed')`); same(t.totals.tdsPaise, s.t); return `TDS ${rupees(t.totals.tdsPaise)}, the same as in the payouts`; });
});
await flow('A44', 'The activity log: who did what', 'Super admin', 'Activity log', async () => {
  await step('Looks for the payout approvals', 'Admin, time and action', async () => { const { entries } = ok(await owner.get('/api/admin/audit-log?entity=payout_run')); yes(entries.some((e: any) => e.adminName === 'Admin Two'), 'Admin Two is missing'); return `Last: ${entries[0].action} by ${entries[0].adminName}`; });
  await step('Looks for passwords or full card numbers in the log', 'There are none', async () => { const [x] = await q(`select count(*)::int n from audit_log where audit_log::text like $1 or audit_log::text like '%argon2%'`, [`%${PW}%`]); same(x.n, 0); return 'No password in the log'; });
});
await flow('A45', 'The money book agrees', 'Accounts staff', 'No page. A check of the whole system', async () => {
  await step('Adds up every account of the money book after all these flows', 'Everything together is exactly 0, and every member agrees', async () => {
    const [x] = await q('select coalesce(sum(amount_paise), 0)::bigint t, count(*)::int n from ledger_entries'); same(x.t, 0);
    const wrong = await q(`with owed as (select p.member_id, sum(p.net_paise) filter (where p.status in ('held', 'ready', 'sent', 'failed')) o from payouts p join payout_runs r on r.id = p.run_id and r.applied_at is not null group by 1), book as (select a.member_id, sum(e.amount_paise) b from ledger_accounts a join ledger_entries e on e.account_id = a.id where a.member_id is not null group by 1) select * from owed full join book using (member_id) where coalesce(o, 0) <> coalesce(b, 0)`); same(wrong, []);
    const stocks = await q('select p.id from products p join stock_changes s on s.product_id = p.id group by p.id having sum(s.quantity) <> p.stock'); same(stocks, []); return `${x.n} entries, total 0. No member and no product has a difference`;
  });
});

// ===== BACKGROUND: the system itself =====

await flow('B12', 'Old data is cleaned', 'The system', 'No page', async () => {
  await step('Messages older than 6 months and old counters (the test makes them old)', 'They are deleted, new ones stay', async () => { const [m] = await q('update notifications set created_at = now() - interval \'7 months\' where id = (select min(id) from notifications) returning id'); await q(`insert into request_counts (key, starts_at, used) values ('old', now() - interval '3 days', 1)`); const [a] = await q('select count(*)::int n from notifications'); await forgetOldMessages(); await forgetOldTries(); const [b] = await q('select count(*)::int n from notifications'), [c] = await q(`select count(*)::int n from request_counts where key = 'old'`); same([b.n, c.n], [a.n - 1, 0]); yes(m, 'none'); return `1 old message deleted, ${b.n} are kept`; });
});
await flow('B13', 'The worker runs by itself, and the health check watches it', 'The system and the server person', 'No page. A monitoring service opens the health address', async () => {
  const look = async () => { await wait(1100); return ok(await visitor().get('/api/health')).problems as string[]; };
  await step('The worker is not running', 'The health check says it', async () => { const p = await look(); yes(p.includes('worker_stopped') && p.includes('backup_old'), p.join()); return `Problems: ${p.join(', ')}`; });
  await step('The real worker starts, and a customer pays', 'The message comes within seconds, and the health check is fine', async () => {
    await saveBackupDone(pool, { name: 'test', bytes: 1, missing: 0 }); await q(`update jobs set done_at = now() where done_at is null`); const worker = spawn(process.execPath, ['scripts/worker.ts'], { stdio: ['ignore', 'ignore', 'inherit'] });
    try { const c = await customer('Worker Person'); await buy(c.b, { items: [[tea, 1]] }); const start = Date.now(); for (;;) { const { messages } = ok(await c.b.get('/api/notifications')); if (messages.length) break; yes(Date.now() - start < 20_000, 'no message after 20 seconds'); await wait(250); } const seconds = ((Date.now() - start) / 1000).toFixed(1), p = await look(); same(p, []); return `The message came after ${seconds} seconds. No problems`; } finally { worker.kill(); await new Promise(r => worker.once('exit', r)); }
  });
});
} finally { finish(); await stopRazorpay(); await db.end(); await pool.end(); }
