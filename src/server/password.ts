import { argon2, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const hash = promisify(argon2);
const COST = { memory: 19456, passes: 2, parallelism: 1 };   // OWASP recommendation for argon2id

const run = (password: string, nonce: Buffer, cost: typeof COST) =>
  hash('argon2id', { message: password.normalize('NFKC'), nonce, tagLength: 32, ...cost });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await run(password, salt, COST);
  return ['argon2id', COST.memory, COST.passes, COST.parallelism, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function checkPassword(password: string, saved: string): Promise<boolean> {
  const [method, memory, passes, parallelism, salt, key] = saved.split('$');
  if (method !== 'argon2id' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await run(password, Buffer.from(salt, 'base64'), { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

let decoy: Promise<string> | undefined;
/** Takes as long as a real check, so nobody can find out which accounts exist by timing. */
export async function pretendToCheck(password: string): Promise<void> {
  await checkPassword(password, await (decoy ??= hashPassword(randomBytes(16).toString('hex'))));
}

export const ONE_TIME_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';     // no 0, O, 1, I or L: they look alike
export const ONE_TIME_HOURS = 24;
export const newOneTimePassword = () => Array.from({ length: 10 }, () => ONE_TIME_LETTERS[randomInt(ONE_TIME_LETTERS.length)]).join('');

const COMMON = ['password', 'passw0rd', 'qwerty', 'qwertyui', 'iloveyou', 'welcome', 'admin', 'almighty', 'india', 'abc', 'krishna', 'ganesh'];
const RUNS = ['01234567890', '09876543210', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop'];

/** Returns what is wrong with a new password, or nothing when it is fine. */
export function passwordProblem(password: string, own: string[], minimum: number): string | undefined {
  const p = password.toLowerCase(), bare = p.replace(/[^a-z]/g, '');
  if (password.length < minimum) return `Use at least ${minimum} letters or numbers.`;
  if (new Set(p).size < 4) return 'This password is too easy. Use different letters and numbers.';
  if (RUNS.some(r => r.includes(p.slice(0, 8)) || r.includes(p.slice(-8)))) return 'This password is too easy. Do not use letters or numbers in order.';
  if (COMMON.includes(p) || (COMMON.includes(bare) && p.length < 12)) return 'This password is too common. Choose a different one.';
  const parts = own.map(o => o.toLowerCase()).filter(o => o.length >= 4);
  if (parts.some(o => p.includes(o))) return 'Do not use your own ID, mobile number or email in the password.';
  return undefined;
}
