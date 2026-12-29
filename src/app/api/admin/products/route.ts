import { z } from 'zod';
import { one, pool, rows, transaction } from '@/server/db.ts';
import { forAdmin, PRODUCT_COLUMNS, productFields, productProblem, saveProduct, withVariants, type Product } from '@/server/products.ts';
import { route } from '@/server/route.ts';
import { inside, PAGE } from '@/server/team.ts';

const id = z.coerce.number().int().positive();
const query = z.object({ search: z.string().trim().toLowerCase().max(100).optional(), categoryId: id.optional(), brandId: id.optional(), published: z.enum(['true', 'false']).optional(), stock: z.literal('low').optional(), before: id.optional() });
const LOW = 'p.stock - p.reserved <= p.low_stock_at';

export const GET = route({ who: 'products:view', query }, async ({ query: q }) => {
  const filters: [string, unknown][] = [['p.search_text LIKE ?', q.search ? inside(q.search) : undefined], ['p.category_id = ?', q.categoryId], ['p.brand_id = ?', q.brandId], ['p.is_published = ?', q.published], ['p.id < ?', q.before]];
  const used = filters.filter(([, v]) => v !== undefined), where = [...used.map(([sql], i) => sql.replace('?', `$${i + 1}`)), ...(q.stock ? [LOW] : [])];
  const [list, low] = await Promise.all([
    rows<Product>(pool, `SELECT ${PRODUCT_COLUMNS} FROM products p ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.id DESC LIMIT ${PAGE + 1}`, used.map(([, v]) => v)),
    one<{ n: number }>(pool, `SELECT count(*)::int AS n FROM products p WHERE p.is_published AND ${LOW}`)]);
  const products = list.slice(0, PAGE).map(forAdmin);
  return { products, next: list.length > PAGE ? products.at(-1)!.id : null, lowStock: low!.n };
});

export const POST = route({ who: 'products:create', body: productFields }, async ({ body, audit }) => {
  try {
    return await transaction(async db => {
      const { now } = await saveProduct(db, undefined, body);
      await audit(db, { action: 'product_added', entity: 'product', entityId: now.id, new: body });
      return { product: await withVariants(db, now) };
    });
  } catch (e) { throw productProblem(e); }
});
