import { z } from 'zod';
import { route } from '@/server/route.ts';
import { listProducts, viewer } from '@/server/shop.ts';

const id = z.coerce.number().int().positive(), price = z.coerce.number().int().min(0).max(1_000_000_000);
const query = z.object({
  search: z.string().trim().max(100).optional(), category: id.optional(), brand: id.optional(), tag: z.string().trim().toLowerCase().max(40).optional(), minPaise: price.optional(), maxPaise: price.optional(),
  inStock: z.literal('true').optional().transform(v => v === 'true'), sort: z.enum(['new', 'price_low', 'price_high']).default('new'), after: z.string().regex(/^\d{1,15}(_\d{1,15})?$/).optional(),
});
export const GET = route({ who: 'everyone', query }, async ({ req, actor, query }) => listProducts(query, viewer(req, actor)));
