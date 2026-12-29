import assert from 'node:assert/strict';
import pg from 'pg';

pg.types.setTypeParser(20, Number);                // ids as numbers, the same as the website
const APIS = (process.env.API_ALL ?? process.env.API!).split(','); let turn = 0;
export const db = new pg.Pool({ connectionString: process.env.OWNER_DATABASE_URL ?? process.env.DATABASE_URL, max: 3 });
export type Reply = { status: number; data: any; code?: string; setCookie: string[] };

/** One browser: it keeps its own login. */
export class Browser {
  cookies = new Map<string, string>();
  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const res = await fetch(APIS[turn++ % APIS.length] + path, {
      method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
    });
    const setCookie = res.headers.getSetCookie();
    for (const c of setCookie) { const [k, v] = c.split(';')[0]!.split('='); if (v) this.cookies.set(k!, v); else this.cookies.delete(k!); }
    const data = await res.json().catch(() => null) as any;
    return { status: res.status, data, code: data?.error?.code, setCookie };
  }
  get = (path: string) => this.send('GET', path);
  post = (path: string, body: unknown = {}) => this.send('POST', path, body);
  patch = (path: string, body: unknown) => this.send('PATCH', path, body);
  put = (path: string, body: unknown) => this.send('PUT', path, body);
  del = (path: string) => this.send('DELETE', path);
  login = (loginName: string, password: string, kind = 'admin') => this.post('/api/auth/login', { kind, loginName, password });
}
export const ok = (r: Reply) => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
export const refused = (r: Reply, status: number, code: string) => assert.deepEqual([r.status, r.code], [status, code], JSON.stringify(r.data));
