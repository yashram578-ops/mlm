import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

/** Every use gets its own key, made from the one secret DATA_KEY in the server's settings. */
const keys = new Map<string, Buffer>();
function key(use: string): Buffer {
  const saved = keys.get(use);
  if (saved) return saved;
  const master = process.env.DATA_KEY ?? '';
  if (!/^[0-9a-f]{64}$/.test(master)) throw new Error('DATA_KEY is missing or wrong in the server settings');
  const made = Buffer.from(hkdfSync('sha256', Buffer.from(master, 'hex'), '', use, 32));
  keys.set(use, made);
  return made;
}

/** The same text always gives the same fingerprint, but nobody can make one without the key. */
export const fingerprint = (use: string, text: string): Buffer => createHmac('sha256', key(use)).update(text).digest();

const VERSION = 1;                                 // lets us change the method later
export function encrypt(text: string): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key('encrypt'), iv);
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), data]);
}
export function decrypt(saved: Buffer): string {
  if (saved[0] !== VERSION) throw new Error('unknown encryption version');
  const d = createDecipheriv('aes-256-gcm', key('encrypt'), saved.subarray(1, 13));
  d.setAuthTag(saved.subarray(13, 29));
  return Buffer.concat([d.update(saved.subarray(29)), d.final()]).toString('utf8');
}
