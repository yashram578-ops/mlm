import { z } from 'zod';
import { say, slugOf, words, type Words } from './catalogue.ts';
import { one, rows, type Db } from './db.ts';
import { ApiError, brokenRule, notFound } from './errors.ts';
import { checkPhotos, photoUrl } from './files.ts';

const paise = z.int().min(1).max(10_000_000_00), short = (max: number) => z.string().trim().min(1).max(max);
export const productFields = z.strictObject({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/, 'Use letters and numbers in the code.'),
  name: words(150), description: words(5000).nullable(), categoryId: z.int().positive(), brandId: z.int().positive().nullable(),
  mrpPaise: paise.nullable(), dpPaise: paise.nullable(), gstBp: z.int().min(0).max(10_000).nullable(),
  hsnCode: z.string().trim().regex(/^\d{4,8}$/, 'The HSN code has 4 to 8 numbers.').nullable(), lowStockAt: z.int().min(0).max(1_000_000),
  tags: z.array(short(40).toLowerCase()).max(20).transform(t => [...new Set(t)]),
  attributes: z.record(short(60), short(200)).refine(a => Object.keys(a).length <= 30, 'At most 30 details.'),
  photoIds: z.array(z.int().positive()).max(10, 'At most 10 photos.').refine(p => new Set(p).size === p.length, 'The same photo is there twice.'),
  isPublished: z.boolean(),
  /** Another flavour or size of this product. Everything that is not sent is copied from it. */
  variantOf: z.int().positive(),
  /** What this one is: Flavour = Mango, Size = 1 kg. null takes it out of its group. */
  options: z.array(z.strictObject({ name: words(40), value: words(60) })).min(1).max(3, 'At most 3 options.').nullable(),
}).partial();
export type ProductChanges = z.output<typeof productFields>;

export type Product = {
  id: number; slug: string; code: string; name: Words; fullName: Words; groupId: number | null; options: { name: Words; value: Words }[] | null; description: Words | null; categoryId: number; brandId: number | null; mrpPaise: number | null; dpPaise: number | null;
  gstBp: number | null; hsnCode: string | null; stock: number; reserved: number; lowStockAt: number; tags: string[]; attributes: Record<string, string>; photoIds: number[]; isPublished: boolean; createdAt: Date;
};
const COLUMNS = {
  code: 'code', description: 'description', categoryId: 'category_id', brandId: 'brand_id', mrpPaise: 'mrp_paise', dpPaise: 'dp_paise', gstBp: 'gst_bp',
  hsnCode: 'hsn_code', lowStockAt: 'low_stock_at', tags: 'tags', attributes: 'attributes', isPublished: 'is_published',
} as const;
const JSON_FIELDS = new Set(['description', 'attributes']);
export const PRODUCT_COLUMNS = `p.id, p.slug, ${Object.entries(COLUMNS).map(([k, c]) => `p.${c} AS "${k}"`).join(', ')}, p.stock, p.reserved, p.created_at AS "createdAt",
  p.group_id AS "groupId", p.name AS "fullName", coalesce((SELECT g.name FROM product_groups g WHERE g.id = p.group_id), p.name) AS name,
  (SELECT jsonb_agg(jsonb_build_object('name', o.name, 'value', p.choices->(o.n::int - 1)) ORDER BY o.n) FROM product_groups g, jsonb_array_elements(g.options) WITH ORDINALITY o(name, n) WHERE g.id = p.group_id) AS options,
  ARRAY(SELECT file_id FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order) AS "photoIds"`;

/** For the admin pages: also what is still missing before it can be sold. */
export const forAdmin = (p: Product) => ({ ...p, photoUrls: p.photoIds.map(id => `/api/files/${id}`), available: p.stock - p.reserved, isLow: p.stock - p.reserved <= p.lowStockAt, missing: missing(p) });
const missing = (p: Pick<Product, 'mrpPaise' | 'dpPaise' | 'gstBp' | 'hsnCode'>) =>
  ([['mrpPaise', 'MRP'], ['dpPaise', 'DP'], ['gstBp', 'GST rate'], ['hsnCode', 'HSN code']] as const).filter(([k]) => p[k] === null).map(([, name]) => name);

export async function getProduct(db: Db, id: number, lock = false): Promise<Product> {
  const p = await one<Product>(db, `SELECT ${PRODUCT_COLUMNS} FROM products p WHERE p.id = $1 ${lock ? 'FOR UPDATE OF p' : ''}`, [id]);
  if (!p) throw notFound('This product');
  return p;
}

/** What is the same for every flavour or size. Changing it on one changes it on all of them. */
const COMMON = ['description', 'categoryId', 'brandId', 'tags'] as const;
/** What a new flavour or size takes from the first one, so staff only type what is different. */
const COPIED = [...COMMON, 'name', 'mrpPaise', 'dpPaise', 'gstBp', 'hsnCode', 'lowStockAt', 'attributes', 'photoIds'] as const;
const only = <K extends keyof Product>(p: Product, keys: readonly K[]) => Object.fromEntries(keys.map(k => [k, p[k]])) as Pick<Product, K>;
const needed = (fields: string[]) => new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: fields.map(field => ({ field, message: 'This is needed.' })) });
/** Protein Powder (Mango, 1 kg). This name is on the cart, the order and the invoice. */
const fullName = (name: Words, choices: Words[]) => Object.fromEntries((['en', 'hi', 'gu'] as const).filter(l => l === 'en' || name[l] || choices.some(c => c[l])).map(l => [l, `${say(name, l)} (${choices.map(c => say(c, l)).join(', ')})`])) as Words;
const searchText = (name: Words, code: string, tags: string[]) => [...Object.values(name), code, ...tags].join(' ').toLowerCase();

/** Adds (without an id) or changes a product. Everything is checked together with what is already saved. */
export async function saveProduct(db: Db, id: number | undefined, changes: ProductChanges): Promise<{ old?: Product; now: Product }> {
  const { variantOf, options, photoIds: photos, ...given } = changes;
  // All flavours and sizes are locked together, in one order, so orders and other staff never block each other.
  const near = [id, variantOf].filter(n => n !== undefined);
  if (near.length) await db.query(`SELECT 1 FROM products WHERE id IN (SELECT unnest($1::bigint[]) UNION SELECT s.id FROM products p JOIN products s ON s.group_id = p.group_id WHERE p.id = ANY($1)) ORDER BY id FOR UPDATE`, [near]);
  const old = id === undefined ? undefined : await getProduct(db, id), first = variantOf === undefined ? undefined : await getProduct(db, variantOf);
  if (first && !options) throw needed(['options']);
  if (first && !first.groupId) throw new ApiError(409, 'OPTIONS_MISSING', 'First write the flavour or size of the first product.');
  if (first && old?.groupId) throw new ApiError(409, 'HAS_VARIANTS', 'This product already has its own flavours or sizes.');
  if (!old) { const empty = (first ? ['code'] as const : ['code', 'name', 'categoryId'] as const).filter(k => changes[k] === undefined); if (empty.length) throw needed([...empty]); }

  const plain = { ...(first && (old ? only(first, COMMON) : only(first, COPIED))), ...given } as Partial<Product>, photoIds = photos ?? (old ? undefined : plain.photoIds);
  delete plain.photoIds; if (first) plain.name = given.name ?? first.name;
  const p = { mrpPaise: null, dpPaise: null, gstBp: null, hsnCode: null, tags: [] as string[], isPublished: false, ...old, ...plain } as Product;
  if (p.isPublished && missing(p).length) throw new ApiError(400, 'VALUES_MISSING', `Fill these first: ${missing(p).join(', ')}.`, { missing: missing(p) });
  if (p.mrpPaise !== null && p.dpPaise !== null && p.dpPaise > p.mrpPaise) throw new ApiError(400, 'DP_TOO_HIGH', 'DP cannot be more than MRP.');
  if (changes.gstBp != null && !await one(db, 'SELECT 1 FROM gst_rates WHERE gst_bp = $1 AND is_active', [changes.gstBp])) throw new ApiError(400, 'WRONG_GST', 'Choose a GST rate from the list.');
  if (photos?.length) await checkPhotos(db, photos, 'product');

  const groupId = await saveGroup(db, { id, groupId: options === null ? null : first?.groupId ?? old?.groupId ?? null, name: p.name, options, isJoining: Boolean(first) });
  const choices = groupId ? options?.map(o => o.value) ?? old!.options!.map(o => o.value) : null;
  // A product that leaves its group keeps its full name, such as Protein Powder (Mango), until staff change it.
  const name = choices ? fullName(p.name, choices) : given.name ?? old?.fullName ?? p.name;
  const { name: _, ...rest } = plain;
  const set = Object.entries(rest).map(([k, v]) => [COLUMNS[k as keyof typeof COLUMNS] as string, JSON_FIELDS.has(k) && v !== null ? JSON.stringify(v) : v] as [string, unknown]);
  set.push(['name', JSON.stringify(name)], ['search_text', searchText(name, p.code, p.tags)], ['group_id', groupId], ['choices', choices && JSON.stringify(choices)], ['choice_key', choices && JSON.stringify(choices.map(c => c.en.toLowerCase()))]);
  if (!old) set.push(['slug', `${slugOf(p.name.en)}-${slugOf(p.code)}`]);                 // the address stays the same when the name changes
  const names = set.map(([c]) => c), values = set.map(([, v]) => v);
  let saved = id;
  if (!old) saved = (await one<{ id: number }>(db, `INSERT INTO products (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, values))!.id;
  else await db.query(`UPDATE products SET ${names.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...values]);
  if (photoIds) {
    await db.query('DELETE FROM product_images WHERE product_id = $1', [saved]);
    await db.query('INSERT INTO product_images (product_id, file_id, sort_order) SELECT $1, id, n FROM unnest($2::bigint[]) WITH ORDINALITY AS x (id, n)', [saved, photoIds]);
  }
  if (groupId && (given.name || COMMON.some(k => k in given))) await saveCommon(db, groupId, p);
  if (old?.groupId && !groupId) await db.query('DELETE FROM product_groups g WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM products WHERE group_id = g.id)', [old.groupId]);
  return { old, now: await getProduct(db, saved!) };
}

const MAX_VARIANTS = 100;
/** Makes the group when the first flavour or size is written. All products of a group have the same options, such as Flavour and Size. */
async function saveGroup(db: Db, g: { id?: number; groupId: number | null; name: Words; options: ProductChanges['options']; isJoining: boolean }): Promise<number | null> {
  if (!g.options) return g.groupId;
  const names = g.options.map(o => o.name), json = JSON.stringify(names);
  if (new Set(names.map(n => n.en.toLowerCase())).size < names.length) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'options', message: 'The same option is there twice.' }] });
  if (!g.groupId) return (await one<{ id: number }>(db, 'INSERT INTO product_groups (name, options) VALUES ($1, $2) RETURNING id', [JSON.stringify(g.name), json]))!.id;
  const now = (await one<{ options: Words[]; others: number }>(db, 'SELECT options, (SELECT count(*)::int FROM products WHERE group_id = g.id AND id IS DISTINCT FROM $2) AS others FROM product_groups g WHERE id = $1', [g.groupId, g.id ?? null]))!, had = now.options.map(o => o.en.toLowerCase());
  if (g.isJoining && now.others >= MAX_VARIANTS) throw new ApiError(409, 'TOO_MANY', `At most ${MAX_VARIANTS} flavours or sizes of one product.`);
  // With others in the group, an option can get a better name, but not another place, and none can be added or taken out.
  const fits = names.length === had.length && names.every((n, i) => { const at = had.indexOf(n.en.toLowerCase()); return at === i || (at < 0 && !g.isJoining); });
  if (now.others > 0 && !fits) throw new ApiError(409, 'OTHER_OPTIONS', `Every one of them needs the same options: ${now.options.map(o => o.en).join(', ')}.`, { options: now.options });
  if (!g.isJoining && json !== JSON.stringify(now.options)) await db.query('UPDATE product_groups SET options = $2 WHERE id = $1', [g.groupId, json]);
  return g.groupId;
}
/** The common name, text, category, brand and tags go to all flavours and sizes. They are already locked. */
async function saveCommon(db: Db, groupId: number, p: Product): Promise<void> {
  await db.query('UPDATE product_groups SET name = $2 WHERE id = $1', [groupId, JSON.stringify(p.name)]);
  const all = (await rows<{ id: number; code: string; choices: Words[] }>(db, 'SELECT id, code, choices FROM products WHERE group_id = $1', [groupId])).map(x => ({ ...x, name: fullName(p.name, x.choices) }));
  await db.query(`UPDATE products p SET name = x.name, search_text = x.words, description = $4, category_id = $5, brand_id = $6, tags = $7 FROM unnest($1::bigint[], $2::jsonb[], $3::text[]) x(id, name, words) WHERE p.id = x.id`,
    [all.map(x => x.id), all.map(x => JSON.stringify(x.name)), all.map(x => searchText(x.name, x.code, p.tags)), p.description && JSON.stringify(p.description), p.categoryId, p.brandId ?? null, p.tags]);
}
/** One product for its admin page, with the list of all its flavours and sizes. */
export async function withVariants(db: Db, p: Product) {
  const all = p.groupId ? await rows<Product>(db, `SELECT ${PRODUCT_COLUMNS} FROM products p WHERE p.group_id = $1 ORDER BY p.id`, [p.groupId]) : [];
  return { ...forAdmin(p), variants: all.map(v => ({ id: v.id, code: v.code, options: v.options, mrpPaise: v.mrpPaise, dpPaise: v.dpPaise, stock: v.stock, available: v.stock - v.reserved, isPublished: v.isPublished, photoUrl: photoUrl(v.photoIds[0] ?? null) })) };
}

export function productProblem(e: unknown): unknown {
  const rule = brokenRule(e);
  if (rule === 'products_code_key' || rule === 'products_slug_key') return new ApiError(409, 'CODE_USED', 'Another product already has this code.');
  if (rule === 'products_group_id_choice_key_key') return new ApiError(409, 'VARIANT_USED', 'This flavour or size is already there.');
  if (rule === 'products_category_id_fkey') return notFound('This category');
  if (rule === 'products_brand_id_fkey') return notFound('This brand');
  return e;
}

export type StockChange = { id: number; quantity: number; stockAfter: number; reason: string; note: string | null; orderId: number | null; adminName: string | null; createdAt: Date };
export const STOCK_COLUMNS = `s.id, s.quantity, s.stock_after AS "stockAfter", s.reason, s.note, s.order_id AS "orderId", a.full_name AS "adminName", s.created_at AS "createdAt"`;
export const stockHistory = (db: Db, productId: number, before: number, page: number) => rows<StockChange>(db, `SELECT ${STOCK_COLUMNS} FROM stock_changes s LEFT JOIN admins a ON a.id = s.admin_id
  WHERE s.product_id = $1 AND s.id < $2 ORDER BY s.id DESC LIMIT ${page + 1}`, [productId, before]);
/** Only the fields that really changed, for the activity log. */
export function changed<T extends object>(old: T, now: T): { old: Partial<T>; new: Partial<T> } {
  const keys = (Object.keys(now) as (keyof T)[]).filter(k => JSON.stringify(old[k]) !== JSON.stringify(now[k]));
  return { old: Object.fromEntries(keys.map(k => [k, old[k]])) as Partial<T>, new: Object.fromEntries(keys.map(k => [k, now[k]])) as Partial<T> };
}
