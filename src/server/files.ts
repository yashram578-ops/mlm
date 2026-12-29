import { randomUUID } from 'node:crypto';
import type { NextRequest } from 'next/server';
import sharp from 'sharp';
import { one, pool, rows, type Db } from './db.ts';
import { ApiError } from './errors.ts';
import type { Permission } from './permissions.ts';
import type { Actor } from './session.ts';
import { getFile, putFile, removeFile } from './storage.ts';

sharp.concurrency(1);                               // several photos at once, one processor core for each
const MAX_BYTES = 8_000_000, MAX_PIXELS = 50_000_000;

export type Purpose = 'product' | 'content' | 'proof' | 'kyc';
/** Who may upload, and who may open a private file that someone else uploaded. */
const RULES: Record<Purpose, { isPrivate: boolean; upload: Permission[] | 'member'; open: Permission[] }> = {
  product: { isPrivate: false, upload: ['products:create', 'products:edit'], open: [] },
  content: { isPrivate: false, upload: ['cms:create', 'cms:edit'], open: [] },
  proof: { isPrivate: true, upload: ['members:correct_profile'], open: ['members:correct_profile', 'audit:view'] },
  kyc: { isPrivate: true, upload: 'member', open: ['kyc:view'] },
};
const mayUse = (actor: Actor, list: Permission[]) => actor.kind === 'admin' && (actor.isSuper || list.some(p => actor.permissions.includes(p)));

export const photoUrl = (id: number | null) => id === null ? null : `/api/files/${id}`;

export async function uploadFile(actor: Actor, purpose: Purpose, req: NextRequest): Promise<{ id: number; url: string }> {
  const rule = RULES[purpose];
  if (rule.upload === 'member' ? actor.kind !== 'member' : !mayUse(actor, rule.upload)) throw new ApiError(403, 'NOT_ALLOWED', 'You do not have access to this.');
  const data = await readBytes(req), key = `${purpose}/${randomUUID()}`;
  let parts: { key: string; data: Buffer }[], type: string;
  if (rule.isPrivate && data.subarray(0, 5).toString('latin1') === '%PDF-') { parts = [{ key, data }]; type = 'application/pdf'; }
  else if (rule.isPrivate) { parts = [{ key, data: await photo(data, 2400, 'jpeg') }]; type = 'image/jpeg'; }
  else {
    const [large, small] = await Promise.all([photo(data, 1200, 'webp'), photo(data, 400, 'webp')]);
    parts = [{ key, data: large }, { key: smallKey(key), data: small }]; type = 'image/webp';
  }
  try {
    for (const p of parts) await putFile(p.key, p.data);
    const { id } = (await one<{ id: number }>(pool, `INSERT INTO files (storage_key, purpose, is_private, mime_type, size_bytes, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [key, purpose, rule.isPrivate, type, parts[0]!.data.length, actor.loginId]))!;
    return { id, url: `/api/files/${id}` };
  } catch (e) { await Promise.all(parts.map(p => removeFile(p.key))).catch(() => {}); throw e; }
}
const smallKey = (key: string) => `${key}-small`;

/** Makes a new, smaller picture. The old one is thrown away, with hidden details such as where it was taken. */
async function photo(data: Buffer, size: number, format: 'webp' | 'jpeg'): Promise<Buffer> {
  try {
    const image = sharp(data, { limitInputPixels: MAX_PIXELS, failOn: 'error' }), { format: from } = await image.metadata();
    if (from !== 'jpeg' && from !== 'png' && from !== 'webp') throw new Error('other format');
    const smaller = image.rotate().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
    return await (format === 'webp' ? smaller.webp({ quality: 80 }) : smaller.flatten({ background: '#ffffff' }).jpeg({ quality: 85 })).toBuffer();
  } catch { throw new ApiError(400, 'NOT_A_PHOTO', 'This photo cannot be used. Choose a JPG, PNG or WebP photo.'); }
}

async function readBytes(req: NextRequest): Promise<Buffer> {
  const tooBig = new ApiError(413, 'TOO_LARGE', 'This file is too big. The most is 8 MB.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) throw tooBig;
  const parts: Uint8Array[] = []; let size = 0;
  for await (const part of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) { size += part.length; if (size > MAX_BYTES) throw tooBig; parts.push(part); }
  if (!size) throw new ApiError(400, 'NO_FILE', 'Choose a file first.');
  return Buffer.concat(parts);
}

export type Opened = { data: Buffer; type: string; isPrivate: boolean; purpose: string; isOwn: boolean };
export async function openFile(actor: Actor | undefined, id: number, small: boolean): Promise<Opened> {
  const missing = new ApiError(404, 'NOT_FOUND', 'This file was not found.');
  const f = await one<{ key: string; type: string; isPrivate: boolean; purpose: Purpose | 'document'; owner: number | null }>(pool,
    `SELECT storage_key AS key, mime_type AS type, is_private AS "isPrivate", purpose, uploaded_by AS owner FROM files WHERE id = $1`, [id]);
  if (!f) throw missing;
  // An admin looking at a member's panel does not get the member's private papers with it.
  const isOwn = actor !== undefined && !actor.switchAdminId && f.owner === actor.loginId;
  if (f.isPrivate && !isOwn && !(actor && f.purpose !== 'document' && mayUse(actor, RULES[f.purpose].open))) throw missing;
  return { data: await getFile(small && !f.isPrivate ? smallKey(f.key) : f.key), type: f.type, isPrivate: f.isPrivate, purpose: f.purpose, isOwn };
}

/** Refuses ids that are not photos made for this use. */
export async function checkPhotos(db: Db, ids: number[], purpose: Purpose): Promise<void> {
  const found = await rows<{ id: number }>(db, 'SELECT id FROM files WHERE id = ANY($1) AND purpose = $2', [ids, purpose]);
  if (found.length !== new Set(ids).size) throw new ApiError(400, 'PHOTO_NOT_FOUND', 'Upload the photo again.');
}
