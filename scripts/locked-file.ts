// Locks and opens backup files. A backup holds everything about every member, so it is never saved readable.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { Transform, Writable, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// The file: 4 letters, 12 random bytes, the locked data, and 16 bytes that prove that nothing was changed.
const START = Buffer.from('ALM1'), HEAD = 16, TAIL = 16;
export function backupKey(): Buffer {
  const k = process.env.BACKUP_KEY ?? '';
  if (!/^[0-9a-f]{64}$/.test(k)) throw new Error('BACKUP_KEY is missing or wrong in the server settings. It is 64 characters, 0-9 and a-f.');
  return Buffer.from(k, 'hex');
}
/** Saved under another name first, so a half file never looks like a good one. "ready" is the program that makes the data: it must end well too. */
export async function lockInto(from: Readable, to: string, ready?: Promise<void>): Promise<number> {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', backupKey(), iv), part = `${to}.part`; let bytes = HEAD + TAIL;
  await mkdir(dirname(to), { recursive: true });
  try {
    const out = createWriteStream(part); out.write(Buffer.concat([START, iv]));
    await pipeline(from, c, new Transform({ transform(d: Buffer, _e, done) { bytes += d.length; done(null, d); }, flush(done) { done(null, c.getAuthTag()); } }), out);
    await ready; const f = await open(part, 'r+'); await f.sync(); await f.close();
    await rename(part, to); return bytes;
  } catch (e) { await rm(part, { force: true }); throw e; }
}
async function opened(path: string) {
  const f = await open(path, 'r');
  try {
    const { size } = await f.stat(), head = Buffer.alloc(HEAD), tail = Buffer.alloc(TAIL);
    if (size < HEAD + TAIL) throw new Error(`${path} is not a complete backup file`);
    await f.read(head, 0, HEAD, 0); await f.read(tail, 0, TAIL, size - TAIL);
    if (!head.subarray(0, 4).equals(START)) throw new Error(`${path} is not a backup file of this system`);
    const d = createDecipheriv('aes-256-gcm', backupKey(), head.subarray(4)); d.setAuthTag(tail);
    return { d, data: createReadStream(path, { start: HEAD, end: Math.max(HEAD, size - TAIL - 1) }), empty: size === HEAD + TAIL };
  } finally { await f.close(); }
}
/** Reads the whole file and refuses it when one byte is different, or the key is wrong. */
export async function checkLocked(path: string): Promise<void> {
  try { await unlockInto(path, new Writable({ write(_d, _e, done) { done(); } })); }
  catch (e) { throw /authenticate/.test(String(e)) ? new Error(`${path} is damaged, or BACKUP_KEY is not the key it was made with`) : e; }
}
/** The end of the file is the proof, so use checkLocked first when the data goes to another program. */
export async function unlockInto(path: string, to: Writable): Promise<void> {
  const { d, data, empty } = await opened(path);
  if (empty) { data.destroy(); d.end(); }
  await (empty ? pipeline(d, to) : pipeline(data, d, to));
}

/** Runs a PostgreSQL program. The password goes through the environment, so it is never seen in the list of programs. */
export function postgres(program: 'pg_dump' | 'pg_restore', url: string, args: string[]) {
  const u = new URL(url), ssl = u.searchParams.get('sslmode');
  const p = spawn(process.env.PG_BIN ? join(process.env.PG_BIN, program) : program, args, { stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1), ...(ssl && { PGSSLMODE: ssl }) } });
  let said = ''; p.stderr.on('data', d => { said = (said + d).slice(-2000); });
  const done = new Promise<void>((good, bad) => {
    p.once('error', e => bad(new Error(`${program} could not start (${e.message}). Set PG_BIN to the folder with the PostgreSQL programs.`)));
    p.once('close', code => code === 0 ? good() : bad(new Error(`${program} stopped: ${said.trim()}`)));
  });
  done.catch(() => {});                              // the caller also waits for it
  return { p, done };
}
