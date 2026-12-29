import { NextResponse } from 'next/server';
import { pool } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { ADMIN_COOKIE, COOKIE, findActor, setLogin } from '@/server/session.ts';

/** Leaving a member's panel brings the admin back to their own login. */
export const POST = route({ who: 'loggedIn', beforePasswordChange: true, whileSwitched: true }, async ({ req, actor }) => {
  await pool.query('UPDATE sessions SET ended_at = now() WHERE id = $1', [actor.sessionId]);
  const token = actor.switchAdminId ? req.cookies.get(ADMIN_COOKIE)?.value : undefined;
  const admin = await findActor(token);
  const back = token !== undefined && admin !== undefined && admin.adminId === actor.switchAdminId;
  const res = NextResponse.json({ ok: true, backToAdmin: back });
  if (back) setLogin(res, token, 'admin'); else res.cookies.delete(COOKIE);
  res.cookies.delete(ADMIN_COOKIE);
  return res;
});
