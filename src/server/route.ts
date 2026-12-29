import { isIP } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { Db } from './db.ts';
import { ApiError } from './errors.ts';
import type { Permission } from './permissions.ts';
import { COOKIE, findActor, type Actor } from './session.ts';

/** Who may use an API: everyone, anyone logged in, a customer, a member, someone who shops (either of them), an Orange or Green member, a super admin, or an admin with one permission. */
type Who = 'everyone' | 'loggedIn' | 'customer' | 'shopper' | 'member' | 'paidMember' | 'super' | Permission | ((params: Params) => Permission | 'super');
type Params = Partial<Record<string, string>>;
export type Audit = { action: string; entity: string; entityId?: string | number; old?: unknown; new?: unknown; reason?: string; proofFileId?: number };
type Input<W extends Who, B, Q> = {
  req: NextRequest; body: B; query: Q; id: number; params: Partial<Record<string, string>>; ip: string | null; device: string | null;
  actor: W extends 'everyone' ? Actor | undefined : W extends 'loggedIn' | 'shopper' ? Actor
    : W extends 'customer' ? Actor & { customerId: number }
    : W extends 'member' | 'paidMember' ? Actor & { memberId: number; placeId: number } : Actor & { adminId: number };
  /** Writes to the activity log. Pass the same transaction, so both are saved together. */
  audit: (db: Db, entry: Audit) => Promise<void>;
};
type Options<W extends Who, B extends z.ZodType, Q extends z.ZodType> = {
  who: W; body?: B; query?: Q;
  /** Allowed while the person still has a one-time password. */
  beforePasswordChange?: boolean;
  /** Allowed while an admin is looking at a member's panel. Everything else is view only. */
  whileSwitched?: boolean;
};

const MAX_BODY = 100_000;
/** An answer of an API is not a page: when somebody opens it as one, it cannot run or load anything. */
const NOTHING = "default-src 'none'; frame-ancestors 'none'";

export function route<W extends Who, B extends z.ZodType = z.ZodUndefined, Q extends z.ZodType = z.ZodUndefined>(
  options: Options<W, B, Q>, work: (input: Input<W, z.output<B>, z.output<Q>>) => Promise<unknown>,
) {
  return async (req: NextRequest, context: { params: Promise<Partial<Record<string, string>>> }): Promise<NextResponse> => {
    try {
      if (req.method !== 'GET') refuseOtherWebsites(req);
      const actor = await findActor(req.cookies.get(COOKIE)?.value);
      const params = (await context.params) ?? {}, id = params.id;
      checkAccess(typeof options.who === 'function' ? options.who(params) : options.who, actor, options.beforePasswordChange ?? false);
      if (actor?.switchAdminId && req.method !== 'GET' && !options.whileSwitched) throw new ApiError(403, 'VIEW_ONLY', 'You are viewing a member\'s panel. Nothing can be changed here.');
      if (/%00/.test(req.url)) throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.');
      if (id !== undefined && !/^[1-9]\d{0,14}$/.test(id)) throw new ApiError(404, 'NOT_FOUND', 'This was not found.');
      const body = options.body ? parse(options.body, await readJson(req)) : undefined;
      const query = options.query ? parse(options.query, Object.fromEntries(req.nextUrl.searchParams)) : undefined;
      const ip = clientIp(req), device = req.headers.get('user-agent')?.slice(0, 200) ?? null;
      const audit = async (db: Db, e: Audit) => {
        await db.query(`INSERT INTO audit_log (admin_id, login_id, action, entity, entity_id, old_values, new_values, reason, ip, proof_file_id)
                        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [actor?.adminId ?? actor?.switchAdminId ?? null, actor?.loginId ?? null, e.action, e.entity, e.entityId ?? null,
            e.old === undefined ? null : JSON.stringify(e.old), e.new === undefined ? null : JSON.stringify(e.new), e.reason ?? null, ip, e.proofFileId ?? null]);
      };
      const result = await work({ req, body, query, id: Number(id), params, ip, device, actor, audit } as Input<W, z.output<B>, z.output<Q>>);
      const res = result instanceof NextResponse ? result : NextResponse.json(result ?? { ok: true });
      if (!res.headers.has('Cache-Control')) res.headers.set('Cache-Control', 'no-store');
      if (!res.headers.has('Content-Security-Policy')) res.headers.set('Content-Security-Policy', NOTHING);
      return res;
    } catch (e) {
      return failure(e, req);
    }
  };
}

/** The page cannot run programs or load anything from another place. */
export const sendPage = (page: string) => new NextResponse(page, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" } });

function checkAccess(who: Exclude<Who, Function>, actor: Actor | undefined, beforeChange: boolean) {
  if (who === 'everyone') return;
  if (!actor) throw new ApiError(401, 'LOGIN_NEEDED', 'Please log in.');
  if (actor.mustChangePassword && !beforeChange) throw new ApiError(403, 'SET_NEW_PASSWORD', 'Set your own password first.');
  if (who === 'loggedIn') return;
  if (who === 'customer' || who === 'shopper') {
    if (actor.kind !== 'customer' && (who === 'customer' || actor.kind !== 'member')) throw new ApiError(403, 'NOT_ALLOWED', 'Please use a shop account.');
    return;
  }
  if (who === 'member' || who === 'paidMember') {
    if (actor.kind !== 'member') throw new ApiError(403, 'NOT_ALLOWED', 'Only members can open this.');
    if (who === 'paidMember' && actor.memberType === 'red') throw new ApiError(403, 'PAY_FIRST', 'Become Orange or Green to add people.');
    return;
  }
  const allowed = actor.kind === 'admin' && (actor.isSuper || (who !== 'super' && actor.permissions.includes(who)));
  if (!allowed) throw new ApiError(403, 'NOT_ALLOWED', 'You do not have access to this.');
}

/** A change must come from our own pages, not from a hidden form on another website. */
function refuseOtherWebsites(req: NextRequest) {
  const origin = req.headers.get('origin');
  const other = origin !== null && (!URL.canParse(origin) || new URL(origin).host !== req.headers.get('host'));
  if (other || req.headers.get('sec-fetch-site') === 'cross-site') throw new ApiError(403, 'WRONG_WEBSITE', 'This request came from another website.');
}

async function readJson(req: NextRequest): Promise<unknown> {
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new ApiError(415, 'JSON_NEEDED', 'Send the details as JSON.');
  const tooBig = new ApiError(413, 'TOO_LARGE', 'The details are too long.');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw tooBig;
  const text = await req.text();
  if (text.length > MAX_BODY) throw tooBig;
  const unreadable = new ApiError(400, 'BAD_JSON', 'The details could not be read.');
  let value: unknown; try { value = JSON.parse(text); } catch { throw unreadable; }
  // Hidden zero characters and half characters cannot be saved in the database.
  if (/\\u0000|\\ud[89a-f][0-9a-f]{2}/i.test(JSON.stringify(value))) throw unreadable;
  return value;
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fields = r.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }));
  throw new ApiError(400, 'CHECK_DETAILS', 'Please check the details.', { fields });
}

/** The nearest proxy adds the last address, so earlier ones (which anyone can fake) are ignored. */
function clientIp(req: NextRequest): string | null {
  const last = req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  return isIP(last) ? last : null;
}

function failure(e: unknown, req: NextRequest): NextResponse {
  let error: ApiError;
  if (e instanceof ApiError) error = e;
  else {
    console.error(req.method, req.nextUrl.pathname, e);    // the full reason stays on the server
    error = new ApiError(500, 'SERVER_PROBLEM', 'Something went wrong. Please try again.');
  }
  return NextResponse.json({ error: { code: error.code, message: error.message, details: error.details } },
    { status: error.status, headers: { 'Cache-Control': 'no-store', 'Content-Security-Policy': NOTHING } });
}
