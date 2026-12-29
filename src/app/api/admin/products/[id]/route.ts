import { pool, transaction } from '@/server/db.ts';
import { changed, getProduct, productFields, productProblem, saveProduct, withVariants } from '@/server/products.ts';
import { route } from '@/server/route.ts';

export const GET = route({ who: 'products:view' }, async ({ id }) => ({ product: await withVariants(pool, await getProduct(pool, id)) }));

export const PATCH = route({ who: 'products:edit', body: productFields }, async ({ id, body, audit }) => {
  try {
    return await transaction(async db => {
      const { old, now } = await saveProduct(db, id, body), difference = changed(old!, now);
      if (Object.keys(difference.new).length) await audit(db, { action: 'product_changed', entity: 'product', entityId: id, ...difference });
      return { product: await withVariants(db, now) };
    });
  } catch (e) { throw productProblem(e); }
});
