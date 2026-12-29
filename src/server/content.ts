import { z } from 'zod';
import { forget, remember } from './cache.ts';
import { say, slugOf, words, type Words } from './catalogue.ts';
import { one, pool, rows, type Db } from './db.ts';
import { ApiError, brokenRule, notFound } from './errors.ts';
import { checkPhotos, photoUrl } from './files.ts';
import { memberId, requestId } from './members.ts';
import { checkWords, forgetWords } from './messages.ts';
import type { Permission } from './permissions.ts';
import type { Actor } from './session.ts';
import { ownerOf } from './shop.ts';
import { PAGE } from './team.ts';

/**
 * Everything on the website that staff can change, in one place. Long text is saved as plain text with simple marks
 * (Markdown). The pages must show it as text and never as HTML, so nobody can hide a program in it.
 */
const text = (max: number) => z.string().trim().min(1, 'This is needed.').max(max), sortOrder = z.int().min(0).max(100_000), fileId = z.int().positive();
const link = z.string().trim().max(300).regex(/^(\/(?!\/)[^\s\\]*|https:\/\/[^\s\\]+)$/, 'Type a link that starts with / or https://.');
const site = z.url({ protocol: /^https$/, error: 'Type a link that starts with https.' }).max(300).nullable(), phone = z.string().trim().regex(/^\+?[0-9][0-9 -]{5,17}$/, 'Type a correct number.').nullable();

/** The number of a YouTube video, from its link. Only that is saved, so no other website can come into the page. */
const youtube = z.string().trim().max(300).transform((v, ctx) => /^(?:(?:https:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/))?([\w-]{11})(?![\w-])/.exec(v)?.[1] ?? (ctx.addIssue({ code: 'custom', message: 'Copy the link of a YouTube video.' }), z.NEVER));

/** "fixed" is the kind when one table keeps two lists. "onlyNew" cannot be changed later. */
type Kind = { fixed?: string; onlyNew?: string[]; table: string; columns: Record<string, string>; shape: z.ZodObject; needed: string[]; order: string; newestFirst?: boolean; extra?: string; from?: string; view: Staff; create?: Staff; edit?: Staff; remove?: Staff };
type Staff = Permission | 'super';
const cms = { view: 'cms:view', create: 'cms:create', edit: 'cms:edit', remove: 'cms:delete' } as const;
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use small letters, numbers and -.').max(60), publishedAt = z.iso.datetime({ offset: true }).nullable();
const ARTICLE = { slug: 'slug', title: 'title', summary: 'summary', body: 'body', photoId: 'file_id', publishedAt: 'published_at' };
const article = z.strictObject({ slug, title: words(150), summary: words(300).nullable(), body: words(30_000), photoId: fileId.nullable(), publishedAt });
const KINDS = {
  pages: { table: 'pages', ...cms, columns: { slug: 'slug', title: 'title', body: 'body', isPublished: 'is_published' }, extra: 't.updated_at AS "updatedAt"', needed: ['title', 'body'], order: 't.slug',
    shape: z.strictObject({ slug, title: words(150), body: words(30_000), isPublished: z.boolean() }) },
  banners: { table: 'banners', ...cms, columns: { kind: 'kind', title: 'title', subtitle: 'subtitle', photoId: 'file_id', link: 'link', sortOrder: 'sort_order', isActive: 'is_active' }, needed: ['kind', 'photoId'], order: 't.kind, t.sort_order, t.id',
    shape: z.strictObject({ kind: z.enum(['banner', 'icon_box']), title: words(150).nullable(), subtitle: words(200).nullable(), photoId: fileId, link: link.nullable(), sortOrder, isActive: z.boolean() }) },
  /** A date in the future: the news appears on that day. Empty: not shown. */
  news: { table: 'news', ...cms, columns: { title: 'title', body: 'body', publishedAt: 'published_at' }, needed: ['title', 'body'], order: 't.id DESC', newestFirst: true,
    shape: z.strictObject({ title: words(200), body: words(20_000), publishedAt }) },
  blogs: { table: 'articles', fixed: 'blog', ...cms, columns: ARTICLE, needed: ['title', 'body'], order: 't.id DESC', newestFirst: true, shape: article },
  /** "sendEmail": the readers get an email when it is published. That happens only once. */
  newsletters: { table: 'articles', fixed: 'newsletter', ...cms, columns: { ...ARTICLE, sendEmail: 'send_email' }, needed: ['title', 'body'], order: 't.id DESC', newestFirst: true, shape: article.extend({ sendEmail: z.boolean() }) },
  /** The people who asked for the newsletter. */
  subscribers: { table: 'newsletter_subscribers', view: 'cms:view', remove: 'cms:delete', columns: { email: 'email', language: 'language' }, extra: 't.created_at AS "createdAt"', needed: [], order: 't.id DESC', newestFirst: true, shape: z.strictObject({}) },
  gallery: { table: 'gallery', ...cms, columns: { kind: 'kind', album: 'album', title: 'title', photoId: 'file_id', video: 'video_id', sortOrder: 'sort_order', isActive: 'is_active' }, onlyNew: ['kind'], needed: ['kind'], order: 't.sort_order, t.id DESC',
    shape: z.strictObject({ kind: z.enum(['photo', 'video']), album: words(80).nullable(), title: words(150).nullable(), photoId: fileId.nullable(), video: youtube.nullable(), sortOrder, isActive: z.boolean() }) },
  /** A message to all members. Deleting it takes it back from everybody. */
  announcements: { table: 'announcements', view: 'super', create: 'super', edit: 'super', remove: 'super', columns: { title: 'title', body: 'body', audience: 'audience', requestId: 'request_id' }, onlyNew: ['audience', 'requestId'], extra: 't.created_at AS "sentAt"', needed: ['title', 'body', 'requestId'],
    order: 't.id DESC', newestFirst: true, shape: z.strictObject({ title: words(150), body: words(2_000), audience: z.enum(['all', 'green', 'orange', 'red']), requestId }) },
  faqs: { table: 'faqs', ...cms, columns: { category: 'category', question: 'question', answer: 'answer', sortOrder: 'sort_order' }, needed: ['category', 'question', 'answer'], order: 't.sort_order, t.id',
    shape: z.strictObject({ category: words(80), question: words(300), answer: words(5_000), sortOrder }) },
  topics: { table: 'ticket_sections', view: 'support:view', create: 'support:edit', edit: 'support:edit', columns: { name: 'name', sortOrder: 'sort_order', isActive: 'is_active' }, needed: ['name'], order: 't.sort_order, t.id',
    shape: z.strictObject({ name: words(80), sortOrder, isActive: z.boolean() }) },
  /** The words of the buyer are never changed by staff. They are shown, hidden or deleted. */
  reviews: { table: 'product_reviews', view: 'cms:view', edit: 'cms:approve', remove: 'cms:delete', columns: { isApproved: 'is_approved' }, needed: [], order: 't.id DESC', newestFirst: true,
    extra: `t.rating, t.comment, t.created_at AS "createdAt", p.id AS "productId", p.group_id AS "groupId", p.name->>'en' AS product, o.order_no AS "orderNo", coalesce(c.full_name, m.full_name) AS name, m.member_code AS "memberCode"`,
    from: 'JOIN products p ON p.id = t.product_id JOIN order_items i ON i.id = t.order_item_id JOIN orders o ON o.id = i.order_id LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN members m ON m.id = o.member_id', shape: z.strictObject({ isApproved: z.boolean() }) },
  /** The words of app messages, SMS and email. */
  messages: { table: 'message_templates', view: 'cms:view', edit: 'cms:edit', columns: { subject: 'subject', body: 'body', smsApprovalId: 'sms_approval_id', isActive: 'is_active' }, extra: 't.code, t.channel', needed: [], order: 't.code, t.channel',
    shape: z.strictObject({ subject: words(150), body: words(1_000), smsApprovalId: z.string().trim().regex(/^\d{5,30}$/, 'Type the approval number.').nullable(), isActive: z.boolean() }) },
} satisfies Record<string, Kind>;
export type ContentKind = keyof typeof KINDS;
/** Only a link to a place on Google Maps. */
const googleMap = z.string().trim().max(500).regex(/^https:\/\/((www\.)?google\.(com|co\.in)\/maps[/?]|maps\.google\.(com|co\.in)\/|maps\.app\.goo\.gl\/)[^\s\\"'<>]*$/, 'Copy the link from Google Maps.').nullable();
const COMPANY = z.strictObject({ slogan: words(150).nullable(), iconId: fileId.nullable(), googleMap, phone, whatsapp: phone, email: z.email('Type a correct email.').max(150).nullable(), address: words(300).nullable(), hours: words(150).nullable(), logoId: fileId.nullable(), facebook: site, instagram: site, youtube: site, x: site }).partial();
type Company = Partial<{ slogan: Words | null; iconId: number | null; googleMap: string | null; phone: string | null; whatsapp: string | null; email: string | null; address: Words | null; hours: Words | null; logoId: number | null; facebook: string | null; instagram: string | null; youtube: string | null; x: string | null }>;

const kindOf = (name: string | undefined): Kind => { if (!name || !Object.hasOwn(KINDS, name)) throw notFound('This list'); return KINDS[name as ContentKind]; };
/** Which permission is needed for this list. A list without that action does not have it. */
export const contentStaff = (action: 'view' | 'create' | 'edit' | 'remove') => ({ kind }: { kind?: string }): Staff => {
  if ((kind === 'company' && (action === 'view' || action === 'edit')) || (kind === 'sent-messages' && action === 'view')) return `cms:${action}`;
  const p = kind === 'company' || kind === 'sent-messages' ? undefined : kindOf(kind)[action]; if (!p) throw new ApiError(404, 'NOT_POSSIBLE', 'This is not possible for this list.'); return p;
};
const mine = (k: Kind) => k.fixed ? `t.kind = '${k.fixed}'` : 'true';
const columnsOf = (k: Kind) => ['t.id', ...Object.entries(k.columns).map(([key, c]) => `t.${c} AS "${key}"`), ...(k.extra ? [k.extra] : [])].join(', ');
type Item = Record<string, unknown> & { id: number };
const withUrl = (x: Item) => 'photoId' in x ? { ...x, photoUrl: photoUrl(x.photoId as number | null) } : x;

// ----- For staff -----

export const contentQuery = z.object({ status: z.enum(['waiting', 'approved', 'sent', 'failed']).optional(), before: memberId.optional() });
export async function listContent(kind: string, q: z.output<typeof contentQuery>) {
  if (kind === 'company') return { items: [{ id: 1, ...await company() }], next: null };
  if (kind === 'sent-messages') return sentMessages(q);
  const k = kindOf(kind), where = [mine(k), ...(q.before && k.newestFirst ? ['t.id < $1'] : []), ...(kind === 'reviews' && q.status ? [q.status === 'approved' ? 't.is_approved' : 'NOT t.is_approved'] : [])];
  const list = await rows<Item>(pool, `SELECT ${columnsOf(k)} FROM ${k.table} t ${k.from ?? ''} WHERE ${where.join(' AND ')} ORDER BY ${k.order} LIMIT ${k.newestFirst ? PAGE + 1 : 1000}`, q.before && k.newestFirst ? [q.before] : []);
  return { items: (k.newestFirst ? list.slice(0, PAGE) : list).map(withUrl), next: k.newestFirst && list.length > PAGE ? list[PAGE - 1]!.id : null };
}
/** Every SMS and email with its result. The number and the email address are partly hidden. */
async function sentMessages(q: z.output<typeof contentQuery>) {
  const list = await rows<{ id: number }>(pool, `SELECT s.id, s.template_code AS code, s.channel, s.status, s.subject, s.body, s.attempts, s.fail_reason AS "failReason", s.created_at AS "createdAt", s.sent_at AS "sentAt", coalesce(m.full_name, c.full_name) AS name, m.member_code AS "memberCode",
      CASE s.channel WHEN 'sms' THEN 'XXXXXX' || right(coalesce(m.mobile, c.mobile), 4) ELSE left(coalesce(m.email, c.email, s.to_email), 2) || '***' || substring(coalesce(m.email, c.email, s.to_email) FROM '@.*$') END AS "sentTo"
    FROM sent_messages s LEFT JOIN members m ON m.login_id = s.login_id LEFT JOIN customers c ON c.login_id = s.login_id
    WHERE ($1::text IS NULL OR s.status = $1) AND ($2::bigint IS NULL OR s.id < $2) ORDER BY s.id DESC LIMIT ${PAGE + 1}`, [q.status ?? null, q.before ?? null]);
  return { items: list.slice(0, PAGE), next: list.length > PAGE ? list[PAGE - 1]!.id : null };
}

export const contentShape = (kind: string, isNew: boolean): z.ZodType<Record<string, unknown>> => {
  if (kind === 'company') return COMPANY;
  const k = kindOf(kind), all: z.ZodType<Record<string, unknown>> = z.strictObject(Object.fromEntries(Object.entries(k.shape.shape).filter(([f]) => isNew || !k.onlyNew?.includes(f)))).partial();
  return isNew ? all.superRefine((v, ctx) => { for (const f of k.needed) if (v[f] === undefined) ctx.addIssue({ code: 'custom', path: [f], message: 'This is needed.' }); }) : all.refine(v => Object.keys(v).length > 0, 'Nothing to change.');
};
/** Adds one (without an id) or changes one. Returns it as it was and as it is now. */
export async function saveContent(db: Db, kind: string, id: number | undefined, changes: Record<string, unknown>): Promise<{ old?: Item; now: Item }> {
  const photos = [...new Set([changes.photoId, changes.logoId, changes.iconId])].filter(p => typeof p === 'number');
  if (photos.length) await checkPhotos(db, photos, 'content');
  if (kind === 'company') {
    if (id !== 1) throw notFound('This record');
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('company', 0))`);
    const old = await savedCompany(db), now = { ...old, ...changes };
    await db.query(`INSERT INTO company_settings (key, value) VALUES ('company', $1) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`, [JSON.stringify(now)]);
    return { old: { id: 1, ...old }, now: { id: 1, ...now } };
  }
  const k = kindOf(kind), read = (n: number) => one<Item>(db, `SELECT ${columnsOf(k)} FROM ${k.table} t ${k.from ?? ''} WHERE t.id = $1 AND ${mine(k)} FOR UPDATE OF t`, [n]), old = id === undefined ? undefined : await read(id);
  if (id !== undefined && !old) throw notFound('This record');
  if (kind === 'messages') checkWords(old!.code as string, changes as { subject?: Words; body?: Words });
  if (kind === 'announcements') checkWords(kind, { ...(changes.title ? { subject: changes.title as Words } : {}), ...(changes.body ? { body: changes.body as Words } : {}) });
  if ('slug' in k.columns && !old) changes.slug ??= slugOf((changes.title as Words).en);
  const names = Object.keys(changes).map(f => k.columns[f]!), values = Object.values(changes).map(v => v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
  if (kind === 'pages') { names.push('updated_at'); values.push(new Date()); }
  if (k.fixed && !old) { names.push('kind'); values.push(k.fixed); }
  const saved = old ? id! : (await one<{ id: number }>(db, `INSERT INTO ${k.table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, values))!.id;
  if (old) await db.query(`UPDATE ${k.table} SET ${names.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...values]);
  return { old, now: withUrl((await read(saved))!) as Item };
}
export async function removeContent(db: Db, kind: string, id: number): Promise<Item> {
  const k = kindOf(kind), old = await one<Item>(db, `SELECT ${columnsOf(k)} FROM ${k.table} t ${k.from ?? ''} WHERE t.id = $1 AND ${mine(k)} FOR UPDATE OF t`, [id]);
  if (!old) throw notFound('This record');
  await db.query(`DELETE FROM ${k.table} WHERE id = $1`, [id]);
  return old;
}
export function contentProblem(e: unknown) {
  const rule = brokenRule(e);
  if (rule === 'articles_kind_slug_key') return new ApiError(409, 'NAME_USED', 'One with this address already exists.');
  if (rule === 'announcements_request_id_key') return new ApiError(409, 'ALREADY_SENT', 'This message was already sent.');
  if (rule === 'gallery_has_file') return new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields: [{ field: 'photoId', message: 'A photo needs a picture, and a video needs a YouTube link.' }] });
  if (rule === 'pages_slug_key') return new ApiError(409, 'NAME_USED', 'A page with this address already exists.');
  if (rule === 'message_templates_check') return new ApiError(400, 'APPROVAL_NEEDED', 'An SMS needs its approval number before it can be turned on.');
  return e;
}
/** This web server shows the change at once. Others follow within a minute. */
export function contentChanged(kind: string, item: Record<string, unknown>): void { if (kind === 'messages') forgetWords(); else forget(kind === 'banners' || kind === 'announcements' ? kind : kind === 'reviews' ? reviewsKey(item.productId as number, item.groupId as number | null) : `content:${kind}`); }

// ----- For everyone -----

const savedCompany = async (db: Db): Promise<Company> => (await one<{ value: Company }>(db, `SELECT value FROM company_settings WHERE key = 'company'`))?.value ?? {};
const company = async () => { const c = await savedCompany(pool); return { ...c, logoUrl: photoUrl(c.logoId ?? null), iconUrl: photoUrl(c.iconId ?? null) }; };
const kept = <T>(kind: string, load: () => Promise<T>) => remember(`content:${kind}`, 60, load);

export const storeQuery = z.object({ slug: z.string().max(60).optional(), before: z.iso.datetime({ offset: true }).optional() });
export async function storeContent(kind: string | undefined, q: z.output<typeof storeQuery>, l: string) {
  if (kind === 'company') { const { logoId: _, iconId: _i, ...c } = await kept(kind, company); return { company: { ...c, slogan: c.slogan ? say(c.slogan, l) : null, address: c.address ? say(c.address, l) : null, hours: c.hours ? say(c.hours, l) : null } }; }
  if (kind === 'faqs') return { faqs: (await kept(kind, () => rows<{ category: Words; question: Words; answer: Words }>(pool, 'SELECT category, question, answer FROM faqs ORDER BY sort_order, id LIMIT 1000'))).map(f => ({ category: say(f.category, l), question: say(f.question, l), answer: say(f.answer, l) })) };
  if (kind === 'pages') {
    const pages = await kept(kind, () => rows<{ slug: string; title: Words; body: Words; updatedAt: Date }>(pool, 'SELECT slug, title, body, updated_at AS "updatedAt" FROM pages WHERE is_published ORDER BY slug LIMIT 200'));
    if (!q.slug) return { pages: pages.map(p => ({ slug: p.slug, title: say(p.title, l) })) };
    const p = pages.find(x => x.slug === q.slug); if (!p) throw notFound('This page');
    return { page: { slug: p.slug, title: say(p.title, l), body: say(p.body, l), updatedAt: p.updatedAt } };
  }
  if (kind === 'news') {
    const load = () => rows<{ id: number; title: Words; body: Words; at: Date }>(pool, `SELECT id, title, body, published_at AS at FROM news WHERE published_at <= now() AND ($1::timestamptz IS NULL OR published_at < $1) ORDER BY published_at DESC, id DESC LIMIT 21`, [q.before ?? null]);
    const list = await (q.before ? load() : kept(kind, load));
    return { news: list.slice(0, 20).map(n => ({ id: n.id, title: say(n.title, l), body: say(n.body, l), publishedAt: n.at })), next: list.length > 20 ? list[19]!.at : null };
  }
  if (kind === 'blogs' || kind === 'newsletters') {
    type Article = { slug: string; title: Words; summary: Words | null; body: Words; photoId: number | null; at: Date };
    const shown = `kind = '${KINDS[kind].fixed}' AND published_at <= now()`, show = (a: Article) => ({ slug: a.slug, title: say(a.title, l), summary: a.summary && say(a.summary, l), photoUrl: photoUrl(a.photoId), publishedAt: a.at });
    if (q.slug) {
      const a = await one<Article>(pool, `SELECT slug, title, summary, body, file_id AS "photoId", published_at AS at FROM articles WHERE ${shown} AND slug = $1`, [q.slug]); if (!a) throw notFound('This page');
      return { article: { ...show(a), body: say(a.body, l) } };
    }
    const load = () => rows<Article>(pool, `SELECT slug, title, summary, file_id AS "photoId", published_at AS at FROM articles WHERE ${shown} AND ($1::timestamptz IS NULL OR published_at < $1) ORDER BY published_at DESC, id DESC LIMIT 21`, [q.before ?? null]);
    const list = await (q.before ? load() : kept(kind, load));
    return { [kind]: list.slice(0, 20).map(show), next: list.length > 20 ? list[19]!.at : null };
  }
  if (kind === 'gallery') {
    const list = await kept(kind, () => rows<{ kind: string; album: Words | null; title: Words | null; photoId: number | null; video: string | null }>(pool, 'SELECT kind, album, title, file_id AS "photoId", video_id AS video FROM gallery WHERE is_active ORDER BY sort_order, id DESC LIMIT 1000'));
    return { gallery: list.map(g => ({ kind: g.kind, album: g.album && say(g.album, l), title: g.title && say(g.title, l), photoUrl: photoUrl(g.photoId) ?? `https://i.ytimg.com/vi/${g.video}/hqdefault.jpg`, videoUrl: g.video && `https://www.youtube-nocookie.com/embed/${g.video}` })) };
  }
  throw notFound('This list');
}

// ----- Newsletter by email -----

/** An email address to join, or the number from the link in an email to stop. */
export const newsletterBody = z.union([z.strictObject({ email: z.email('Type a correct email.').max(200).toLowerCase() }), z.strictObject({ leave: z.uuid() })]);
/** The answer is always the same, so nobody can find out whose address is in the list. */
export async function newsletter(b: z.output<typeof newsletterBody>, language: string): Promise<void> {
  if ('leave' in b) await pool.query('DELETE FROM newsletter_subscribers WHERE token = $1', [b.leave]);
  else await pool.query('INSERT INTO newsletter_subscribers (email, language) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET language = excluded.language', [b.email, language]);
}

// ----- Reviews -----

export const reviewBody = z.strictObject({ itemId: z.int().positive(), rating: z.int().min(1).max(5), comment: text(1_000).nullable().default(null) });
/** Only for a product from my own order that has arrived. Sending again changes it, and staff look at it again. */
export async function saveReview(actor: Actor, b: z.output<typeof reviewBody>): Promise<void> {
  const o = ownerOf(actor), item = await one<{ productId: number; groupId: number | null; status: string }>(pool, `SELECT i.product_id AS "productId", p.group_id AS "groupId", o.status FROM order_items i JOIN products p ON p.id = i.product_id JOIN orders o ON o.id = i.order_id WHERE i.id = $1 AND o.${o.column} = $2`, [b.itemId, o.id]);
  if (!item) throw notFound('This product in your orders');
  if (item.status !== 'delivered') throw new ApiError(409, 'NOT_DELIVERED', 'You can write a review after the product has arrived.');
  await pool.query(`INSERT INTO product_reviews (order_item_id, product_id, rating, comment) VALUES ($1, $2, $3, $4)
    ON CONFLICT (order_item_id) DO UPDATE SET rating = excluded.rating, comment = excluded.comment, is_approved = false, created_at = now() WHERE (product_reviews.rating, product_reviews.comment) IS DISTINCT FROM (excluded.rating, excluded.comment)`, [b.itemId, item.productId, b.rating, b.comment]);
  forget(reviewsKey(item.productId, item.groupId));
}
const reviewsKey = (productId: number, groupId: number | null) => `reviews:${groupId ? `group-${groupId}` : productId}`;
/** All flavours and sizes share their reviews. Only the first name is shown. */
export const reviewsOf = (productId: number, groupId: number | null) => remember(reviewsKey(productId, groupId), 60, async () => {
  const which = groupId ? 'product_id = ANY(ARRAY(SELECT id FROM products WHERE group_id = $1))' : 'product_id = $1', values = [groupId ?? productId];
  const [sum, latest] = await Promise.all([one<{ count: number; rating: number | null }>(pool, `SELECT count(*)::int AS count, round(avg(rating), 1)::float AS rating FROM product_reviews WHERE ${which} AND is_approved`, values),
    rows(pool, `SELECT r.rating, r.comment, r.created_at AS "createdAt", split_part(coalesce(c.full_name, m.full_name), ' ', 1) AS name FROM product_reviews r JOIN order_items i ON i.id = r.order_item_id JOIN orders o ON o.id = i.order_id
      LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN members m ON m.id = o.member_id WHERE r.${which} AND r.is_approved ORDER BY r.id DESC LIMIT 20`, values)]);
  return { ...sum!, latest };
});
