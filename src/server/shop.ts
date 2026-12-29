import type { NextRequest } from 'next/server';
import { say, shopMenu, type Menu, type Words } from './catalogue.ts';
import { reviewsOf } from './content.ts';
import { one, pool, rows, type Db } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { photoUrl } from './files.ts';
import type { Actor } from './session.ts';
import { inside } from './team.ts';

/**
 * What this person pays: customers and Red members MRP, Green members DP, Orange members
 * choose at checkout. DP is never sent to anyone who cannot use it.
 */
export type PriceType = 'MRP' | 'DP' | 'CHOOSE';
export const priceType = (actor: Actor | undefined): PriceType => actor?.kind !== 'member' ? 'MRP' : actor.memberType === 'green' ? 'DP' : actor.memberType === 'orange' ? 'CHOOSE' : 'MRP';
export function languageOf(req: NextRequest, actor: Actor | undefined): string {
  const l = actor?.language ?? req.cookies.get('language')?.value;
  return l === 'hi' || l === 'gu' ? l : 'en';
}
export type Viewer = { price: PriceType; language: string };
export const viewer = (req: NextRequest, actor: Actor | undefined): Viewer => ({ price: priceType(actor), language: languageOf(req, actor) });

export const PER_PAGE = 24;
export type Row = { id: number; slug: string; name: Words; mrpPaise: number; dpPaise: number; available: number; photoId: number | null; groupId: number | null };
export const CARD = `p.id, p.slug, p.group_id AS "groupId", p.name, p.mrp_paise AS "mrpPaise", p.dp_paise AS "dpPaise", p.stock - p.reserved AS available,
  (SELECT file_id FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order LIMIT 1) AS "photoId"`;
/**
 * $1 = shown categories, $2 = shown brands. Nearly every product is in these lists, so an index on them only costs time.
 * "+ 0" keeps PostgreSQL from using it.
 */
export const SHOWN = 'p.is_published AND p.category_id + 0 = ANY($1) AND (p.brand_id IS NULL OR p.brand_id + 0 = ANY($2))';

const stockWords = (available: number) => ({ inStock: available > 0, onlyLeft: available > 0 && available <= 10 ? available : null });
export function card(p: Row, v: Viewer) {
  return { id: p.id, slug: p.slug, name: say(p.name, v.language), photoUrl: photoUrl(p.photoId), mrpPaise: p.mrpPaise, ...(v.price === 'MRP' ? {} : { dpPaise: p.dpPaise }), ...stockWords(p.available) };
}

export type Wanted = { search?: string; category?: number; brand?: number; tag?: string; minPaise?: number; maxPaise?: number; inStock?: boolean; sort: 'new' | 'price_low' | 'price_high'; after?: string };
export async function listProducts(q: Wanted, v: Viewer, page = PER_PAGE) {
  const menu = await shopMenu(), values: unknown[] = [menu.categoryIds, menu.brandIds], where = [SHOWN];
  const add = (sql: string, value: unknown) => { values.push(value); where.push(sql.replaceAll('?', `$${values.length}`)); };
  for (const word of (q.search ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6)) {
    // A word may be in the product's text or be the name of its brand.
    const brands = menu.brands.filter(b => b.name.toLowerCase().includes(word)).map(b => b.id);
    values.push(inside(word), brands); where.push(brands.length ? `(p.search_text LIKE $${values.length - 1} OR p.brand_id = ANY($${values.length}))` : `(p.search_text LIKE $${values.length - 1} AND $${values.length}::bigint[] IS NOT NULL)`);
  }
  if (q.category) add('p.category_id = ANY(?)', inCategory(menu, q.category));
  if (q.brand) add('p.brand_id = ?', q.brand);
  if (q.tag) add('p.tags @> ARRAY[?::text]', q.tag);
  if (q.minPaise !== undefined) add('p.mrp_paise >= ?', q.minPaise);
  if (q.maxPaise !== undefined) add('p.mrp_paise <= ?', q.maxPaise);
  if (q.inStock) where.push('p.stock > p.reserved');
  // One product with many flavours or sizes is one card: the first of them that fits what the person asked for.
  const first = { new: 's.id > p.id', price_low: '(s.mrp_paise, s.id) < (p.mrp_paise, p.id)', price_high: '(s.mrp_paise, s.id) > (p.mrp_paise, p.id)' }[q.sort];
  where.push(`(p.group_id IS NULL OR NOT EXISTS (SELECT 1 FROM products s WHERE s.group_id = p.group_id AND ${first} AND ${where.join(' AND ').replace(/\bp\./g, 's.')}))`);
  if (q.after) {
    const [price, id] = q.sort === 'new' ? [0, Number(q.after)] : q.after.split('_').map(Number);
    if (!Number.isSafeInteger(price) || !Number.isSafeInteger(id)) throw new ApiError(400, 'WRONG_PAGE', 'Please open the list again.');
    if (q.sort === 'new') add('p.id < ?', id);
    else { values.push(price, id); where.push(`(p.mrp_paise, p.id) ${q.sort === 'price_low' ? '>' : '<'} ($${values.length - 1}, $${values.length})`); }
  }
  const order = { new: 'p.id DESC', price_low: 'p.mrp_paise, p.id', price_high: 'p.mrp_paise DESC, p.id DESC' }[q.sort];
  const list = await rows<Row>(pool, `SELECT ${CARD} FROM products p WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${page + 1}`, values), shown = list.slice(0, page), last = shown.at(-1);
  const groups = await groupsOf(menu, shown.flatMap(p => p.groupId ?? []));
  return { products: shown.map(p => groupCard(p, groups.get(p.groupId ?? 0), v)), next: list.length > page && last ? (q.sort === 'new' ? String(last.id) : `${last.mrpPaise}_${last.id}`) : null };
}
type Group = { id: number; name: Words; count: number; mrpPaise: number; dpPaise: number; inStock: boolean };
/** All flavours and sizes that are in the shop, counted for the cards of one page. */
async function groupsOf(menu: Menu, ids: number[]): Promise<Map<number, Group>> {
  if (!ids.length) return new Map();
  return new Map((await rows<Group>(pool, `SELECT g.id, g.name, count(*)::int AS count, min(p.mrp_paise) AS "mrpPaise", min(p.dp_paise) AS "dpPaise", bool_or(p.stock > p.reserved) AS "inStock"
    FROM products p JOIN product_groups g ON g.id = p.group_id WHERE ${SHOWN} AND p.group_id = ANY($3) GROUP BY g.id`, [menu.categoryIds, menu.brandIds, ids])).map(g => [g.id, g]));
}
/** "variants" is there when people can choose: 3 flavours, from ₹250. */
const groupCard = (p: Row, g: Group | undefined, v: Viewer) => !g || g.count < 2 ? { ...card(p, v), variants: null }
  : { ...card(p, v), name: say(g.name, v.language), inStock: g.inStock, onlyLeft: null, variants: { count: g.count, fromMrpPaise: g.mrpPaise, ...(v.price === 'MRP' ? {} : { fromDpPaise: g.dpPaise }) } };
const inCategory = (menu: Menu, id: number) => menu.categories.filter(c => c.id === id || c.parentId === id).map(c => c.id);

export async function showProduct(slug: string, v: Viewer) {
  const menu = await shopMenu();
  const p = await one<Row & { description: Words | null; attributes: Record<string, string>; categoryId: number; brandId: number | null; photoIds: number[] }>(pool, `
    SELECT ${CARD}, p.description, p.attributes, p.category_id AS "categoryId", p.brand_id AS "brandId", ARRAY(SELECT file_id FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order) AS "photoIds"
    FROM products p WHERE ${SHOWN} AND p.slug = $3`, [menu.categoryIds, menu.brandIds, slug]);
  if (!p) throw notFound('This product');
  const category = menu.categories.find(c => c.id === p.categoryId)!, [reviews, choice] = await Promise.all([reviewsOf(p.id, p.groupId), p.groupId ? choicesOf(menu, p.groupId, p.id, v) : { options: [], variants: [] }]);
  return { ...card(p, v), ...choice, description: p.description ? say(p.description, v.language) : '', attributes: p.attributes, photoUrls: p.photoIds.map(photoUrl),
    category: { id: category.id, name: say(category.name, v.language) }, brand: menu.brands.find(b => b.id === p.brandId)?.name ?? null, reviews };
}

/** The common name, what this one is, and every flavour and size to choose from. */
async function choicesOf(menu: Menu, groupId: number, id: number, v: Viewer) {
  const [g, list] = await Promise.all([one<{ name: Words; options: Words[] }>(pool, 'SELECT name, options FROM product_groups WHERE id = $1', [groupId]),
    rows<Row & { choices: Words[] }>(pool, `SELECT ${CARD}, p.choices FROM products p WHERE ${SHOWN} AND p.group_id = $3 ORDER BY p.id`, [menu.categoryIds, menu.brandIds, groupId])]);
  const said = (choices: Words[]) => g!.options.map((o, i) => ({ name: say(o, v.language), value: say(choices[i]!, v.language) }));
  return { name: say(g!.name, v.language), options: said(list.find(x => x.id === id)?.choices ?? []), variants: list.map(x => ({ ...card(x, v), options: said(x.choices) })) };
}

/** The menu in one language, for the home page and the filters. */
export async function menuFor(language: string) {
  const { categories, brands } = await shopMenu();
  return { categories: categories.map(c => ({ id: c.id, parentId: c.parentId, slug: c.slug, name: say(c.name, language), photoUrl: photoUrl(c.photoId) })), brands: brands.map(b => ({ id: b.id, name: b.name, photoUrl: photoUrl(b.photoId) })) };
}

// ----- Cart and wishlist -----

/** The cart belongs to a customer or to a member account. The column name comes only from here. */
export const ownerOf = (actor: Actor) => actor.kind === 'member' ? { column: 'member_id', id: actor.memberId! } as const : { column: 'customer_id', id: actor.customerId! } as const;
export const MAX_QUANTITY = 99, MAX_PRODUCTS = 50;

export async function showCart(db: Db, actor: Actor, v: Viewer) {
  const menu = await shopMenu(), owner = ownerOf(actor);
  const list = await rows<Row & { quantity: number; shown: boolean }>(db, `SELECT ${CARD}, c.quantity, (${SHOWN}) AS shown FROM cart_items c JOIN products p ON p.id = c.product_id WHERE c.${owner.column} = $3 ORDER BY c.id`, [menu.categoryIds, menu.brandIds, owner.id]);
  const items = list.map(p => ({ ...card(p, v), quantity: p.quantity, mrpTotalPaise: p.mrpPaise * p.quantity, ...(v.price === 'MRP' ? {} : { dpTotalPaise: p.dpPaise * p.quantity }),
    problem: !p.shown ? 'NOT_SOLD' : p.available < p.quantity ? 'NOT_ENOUGH' : null }));
  const good = items.filter(i => !i.problem), sum = (f: (i: (typeof items)[number]) => number) => good.reduce((t, i) => t + f(i), 0);
  return { priceType: v.price, items, count: items.reduce((t, i) => t + i.quantity, 0), mrpTotalPaise: sum(i => i.mrpTotalPaise), ...(v.price === 'MRP' ? {} : { dpTotalPaise: sum(i => i.dpTotalPaise ?? 0) }), canOrder: items.length > 0 && good.length === items.length };
}

/** Products that are in the shop now. */
export async function shownProduct(db: Db, id: number): Promise<{ available: number }> {
  const menu = await shopMenu();
  const p = await one<{ available: number }>(db, `SELECT p.stock - p.reserved AS available FROM products p WHERE ${SHOWN} AND p.id = $3`, [menu.categoryIds, menu.brandIds, id]);
  if (!p) throw notFound('This product');
  return p;
}
export async function showWishlist(customerId: number, v: Viewer) {
  const menu = await shopMenu();
  const list = await rows<Row>(pool, `SELECT ${CARD} FROM wishlist_items w JOIN products p ON p.id = w.product_id WHERE ${SHOWN} AND w.customer_id = $3 ORDER BY p.id DESC`, [menu.categoryIds, menu.brandIds, customerId]);
  return { products: list.map(p => card(p, v)) };
}
/** One person's own changes wait for each other, so limits hold even with fast tapping. */
export const oneAtATime = (db: Db, actor: Actor) => db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`shopper:${actor.loginId}`]);
