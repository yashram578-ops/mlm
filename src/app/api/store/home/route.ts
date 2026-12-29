import { remember } from '@/server/cache.ts';
import { pool, rows } from '@/server/db.ts';
import { photoUrl } from '@/server/files.ts';
import { route } from '@/server/route.ts';
import { listProducts, menuFor, viewer } from '@/server/shop.ts';
import { say, type Words } from '@/server/catalogue.ts';

type Banner = { kind: string; title: Words | null; subtitle: Words | null; photoId: number; link: string | null };
const banners = () => remember('banners', 60, () => rows<Banner>(pool, 'SELECT kind, title, subtitle, file_id AS "photoId", link FROM banners WHERE is_active ORDER BY sort_order, id'));

/** One call for the home page. The app keeps the categories and brands for the menu and filters. */
export const GET = route({ who: 'everyone' }, async ({ req, actor }) => {
  const v = viewer(req, actor);
  const [list, menu, fresh] = await Promise.all([banners(), menuFor(v.language), remember(`new:${v.price}:${v.language}`, 30, () => listProducts({ sort: 'new' }, v, 12))]);
  return { banners: list.map(b => ({ kind: b.kind, title: b.title && say(b.title, v.language), subtitle: b.subtitle && say(b.subtitle, v.language), photoUrl: photoUrl(b.photoId), link: b.link })), ...menu, newProducts: fresh.products };
});
