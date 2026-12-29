import { z } from 'zod';
import { forget, remember } from './cache.ts';
import { one, pool, rows, type Db } from './db.ts';
import { ApiError, brokenRule, notFound } from './errors.ts';
import { checkPhotos, photoUrl } from './files.ts';

/** Text in three languages. English is required; an empty language shows English. */
export type Words = { en: string; hi?: string; gu?: string };
export const words = (max: number) => z.strictObject({ en: z.string().trim().min(1, 'English text is needed.').max(max), hi: z.string().trim().max(max).optional(), gu: z.string().trim().max(max).optional() })
  .transform(w => Object.fromEntries(Object.entries(w).filter(([, v]) => v)) as Words);
export const say = (w: Words, language: string): string => w[language as keyof Words] ?? w.en;

const fileId = z.int().positive(), order = z.int().min(0).max(100_000);
export const KINDS = {
  categories: z.strictObject({ name: words(80), parentId: z.int().positive().nullable(), photoId: fileId.nullable(), isActive: z.boolean(), sortOrder: order }).partial(),
  brands: z.strictObject({ name: z.string().trim().min(1, 'Type a name.').max(80), photoId: fileId.nullable(), isActive: z.boolean() }).partial(),
};
export type Kind = keyof typeof KINDS;
export const readKind = (text: string | undefined): Kind => { if (text !== 'categories' && text !== 'brands') throw notFound('This list'); return text; };

export type Category = { id: number; parentId: number | null; slug: string; name: Words; photoId: number | null; isActive: boolean; sortOrder: number };
export type Brand = { id: number; name: string; photoId: number | null; isActive: boolean };
const COLUMNS = {
  categories: { name: 'name', parentId: 'parent_id', photoId: 'image_file_id', isActive: 'is_active', sortOrder: 'sort_order' },
  brands: { name: 'name', photoId: 'logo_file_id', isActive: 'is_active' },
} as const;
const SELECT = {
  categories: 'SELECT id, parent_id AS "parentId", slug, name, image_file_id AS "photoId", is_active AS "isActive", sort_order AS "sortOrder" FROM categories',
  brands: 'SELECT id, name, logo_file_id AS "photoId", is_active AS "isActive" FROM brands',
};
const withUrl = <T extends { photoId: number | null }>(x: T) => ({ ...x, photoUrl: photoUrl(x.photoId) });

export async function wholeCatalogue() {
  const [categories, brands, gst] = await Promise.all([rows<Category>(pool, `${SELECT.categories} ORDER BY sort_order, id`), rows<Brand>(pool, `${SELECT.brands} ORDER BY name`),
    rows<{ gstBp: number }>(pool, 'SELECT gst_bp AS "gstBp" FROM gst_rates WHERE is_active ORDER BY gst_bp')]);
  return { categories: categories.map(withUrl), brands: brands.map(withUrl), gstRates: gst.map(g => g.gstBp) };
}

export const slugOf = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

/** Adds (without an id) or changes one category or brand. Returns it as it was and as it is now. */
export async function saveCatalogue(db: Db, kind: Kind, id: number | undefined, changes: Record<string, unknown>): Promise<{ old?: Category | Brand; now: Category | Brand }> {
  const old = id === undefined ? undefined : await one<Category | Brand>(db, `${SELECT[kind]} WHERE id = $1 FOR UPDATE`, [id]);
  if (id !== undefined && !old) throw notFound(kind === 'brands' ? 'This brand' : 'This category');
  if (!old && changes.name === undefined) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'name', message: 'Type a name.' }] });
  if (typeof changes.photoId === 'number') await checkPhotos(db, [changes.photoId], 'product');
  if (typeof changes.parentId === 'number') await checkParent(db, id, changes.parentId);

  const set = Object.entries(changes).map(([key, v]) => [(COLUMNS[kind] as Record<string, string>)[key]!, key === 'name' && kind === 'categories' ? JSON.stringify(v) : v] as const);
  if (!old && kind === 'categories') set.push(['slug', await freeSlug(db, slugOf((changes.name as Words).en))]);
  const values = set.map(([, v]) => v), names = set.map(([c]) => c);
  let saved = id;
  if (old) { if (set.length) await db.query(`UPDATE ${kind} SET ${names.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...values]); }
  else saved = (await one<{ id: number }>(db, `INSERT INTO ${kind} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, values))!.id;
  return { old, now: withUrl((await one<Category | Brand>(db, `${SELECT[kind]} WHERE id = $1`, [saved]))!) };
}

/** Two steps only, such as Health > Tea. So the menu stays simple. */
async function checkParent(db: Db, id: number | undefined, parentId: number) {
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('category-parents', 0))`);
  const parent = await one<{ top: boolean }>(db, 'SELECT parent_id IS NULL AS top FROM categories WHERE id = $1', [parentId]);
  if (!parent) throw notFound('The main category');
  const hasChildren = id !== undefined && await one(db, 'SELECT 1 FROM categories WHERE parent_id = $1 LIMIT 1', [id]);
  if (parentId === id || !parent.top || hasChildren) throw new ApiError(409, 'TOO_DEEP', 'A category can be only inside a main category.');
}
async function freeSlug(db: Db, base: string): Promise<string> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`category-slug:${base}`]);
  const used = new Set((await rows<{ slug: string }>(db, `SELECT slug FROM categories WHERE slug = $1 OR slug LIKE $1 || '-%'`, [base])).map(r => r.slug));
  for (let i = 1; ; i++) { const slug = i === 1 ? base : `${base}-${i}`; if (!used.has(slug)) return slug; }
}
export const catalogueProblem = (e: unknown) => brokenRule(e) === 'brands_name_key' ? new ApiError(409, 'NAME_USED', 'This brand already exists.') : e;

// ----- What the shop shows -----

export type Menu = { categories: Category[]; brands: Brand[]; categoryIds: number[]; brandIds: number[] };
/** Only what is turned on. A category inside a turned-off main category is hidden too. */
export const shopMenu = (): Promise<Menu> => remember('menu', 60, async () => {
  const [all, brands] = await Promise.all([rows<Category>(pool, `${SELECT.categories} WHERE is_active ORDER BY sort_order, id`), rows<Brand>(pool, `${SELECT.brands} WHERE is_active ORDER BY name`)]);
  const on = new Set(all.map(c => c.id)), categories = all.filter(c => c.parentId === null || on.has(c.parentId));
  return { categories, brands, categoryIds: categories.map(c => c.id), brandIds: brands.map(b => b.id) };
});
export const menuChanged = () => forget('menu');
