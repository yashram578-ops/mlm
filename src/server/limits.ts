import { isIPv6 } from 'node:net';
import { one, pool } from './db.ts';
import { ApiError } from './errors.ts';

/** How often something may be tried in one hour. High enough for a joining event with many people. */
const PER_HOUR = { joinByLink: 300, joinFromOnePlace: 100, addMember: 100, checkMember: 200, upload: 300, register: 60, order: 60, payment: 200, ticket: 30, review: 60, newsletter: 60, report: 60 } as const;

export async function slowDown(what: keyof typeof PER_HOUR, who: string | number | null): Promise<void> {
  if (who === null) return;
  const row = await one<{ used: number }>(pool, `INSERT INTO request_counts (key, starts_at, used) VALUES ($1, date_trunc('hour', now()), 1)
    ON CONFLICT (key, starts_at) DO UPDATE SET used = request_counts.used + 1 RETURNING used`, [`${what}:${who}`]);
  if (row!.used > PER_HOUR[what]) throw new ApiError(429, 'TOO_MANY_TRIES', 'Too many tries. Please wait one hour and try again.');
}

/** One home or phone gets a whole IPv6 group, so the group is counted, not each address. */
export function connection(ip: string | null): string | null {
  if (!ip || !isIPv6(ip) || ip.includes('.')) return ip;
  const [start = '', end] = ip.split('::'), a = start.split(':').filter(Boolean), b = (end ?? '').split(':').filter(Boolean);
  const full = end === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full.slice(0, 4).map(p => p.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}
