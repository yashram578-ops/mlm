/** The only place where the pages talk to the APIs. */
export class ApiProblem extends Error {
  readonly status: number; readonly code: string; readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) { super(message); this.status = status; this.code = code; this.details = details; }
}
/** The page that is open listens to this, and shows the login page. */
export const LOGGED_OUT = 'almighty:logged-out';
const NO_INTERNET = 'No internet. Check your connection and try again.', PROBLEM = 'Something went wrong. Please try again.';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try { res = await fetch(`/api/${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }) }); }
  catch { throw new ApiProblem(0, 'NO_INTERNET', NO_INTERNET); }
  const answer = await res.json().catch(() => undefined);
  if (res.ok) return answer as T;
  const e = answer?.error, problem = new ApiProblem(res.status, e?.code ?? 'SERVER_PROBLEM', e?.message ?? PROBLEM, e?.details);
  if (problem.code === 'LOGIN_NEEDED') window.dispatchEvent(new Event(LOGGED_OUT));
  throw problem;
}
export const api = {
  get: <T>(path: string, query: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    return call<T>('GET', q.size ? `${path}?${q}` : path);
  },
  post: <T>(path: string, body?: unknown) => call<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => call<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => call<T>('PUT', path, body),
  remove: <T>(path: string) => call<T>('DELETE', path),
};

/** What to show. When one field is wrong, its own message says more than "Please check the details." */
export function problemText(e: unknown): string {
  if (!(e instanceof ApiProblem)) { console.error(e); return PROBLEM; }
  const fields = (e.details as { fields?: { message: string }[] } | undefined)?.fields;
  return fields?.[0]?.message ?? e.message;
}
