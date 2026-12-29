import { NextResponse } from 'next/server';
import { z } from 'zod';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { verifyPassword } from '@/server/login.ts';
import { route } from '@/server/route.ts';
import { ADMIN_COOKIE, findActor, setLanguage, setLogin, startSession } from '@/server/session.ts';

const body = z.strictObject({
  kind: z.enum(['member', 'customer', 'admin']),
  loginName: z.string().trim().toLowerCase().min(1, 'Type your ID.').max(200),
  password: z.string().min(1, 'Type your password.').max(200),
});

export const POST = route({ who: 'everyone', body, whileSwitched: true }, async ({ body, device, ip }) => {
  // Members may type only the 7 numbers of their ID.
  const name = body.kind === 'member' && /^\d{7}$/.test(body.loginName) ? `alm${body.loginName}` : body.loginName;
  const login = await verifyPassword(body.kind, name, body.password);
  const token = await transaction(db => startSession(db, login.id, body.kind, device, ip));
  const actor = await findActor(token);
  if (!actor) throw new ApiError(403, 'ACCOUNT_BLOCKED', 'This account is blocked. Please contact us.');

  const res = NextResponse.json({ kind: actor.kind, name: actor.name, mustChangePassword: actor.mustChangePassword });
  setLogin(res, token, actor.kind);
  res.cookies.delete(ADMIN_COOKIE);
  if (actor.language) setLanguage(res, actor.language);
  return res;
});
