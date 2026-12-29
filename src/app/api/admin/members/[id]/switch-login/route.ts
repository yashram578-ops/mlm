import { NextResponse } from 'next/server';
import { lockMember } from '@/server/admin-members.ts';
import { transaction } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { route } from '@/server/route.ts';
import { ADMIN_COOKIE, COOKIE, setLogin, startSession } from '@/server/session.ts';

/** Opens the member's panel for looking only. Logging out there brings the admin back. */
export const POST = route({ who: 'members:switch_login' }, async ({ req, id, actor, device, ip, audit }) => {
  const opened = await transaction(async db => {
    const m = await lockMember(db, id);
    if (m.status === 'blocked') throw new ApiError(409, 'MEMBER_BLOCKED', 'This member is blocked, so the panel cannot be opened.');
    await audit(db, { action: 'switch_login', entity: 'member', entityId: id });
    return { token: await startSession(db, m.loginId, 'member', device, ip, actor.adminId), name: m.name };
  });
  const res = NextResponse.json({ ok: true, name: opened.name });
  setLogin(res, req.cookies.get(COOKIE)!.value, 'admin', ADMIN_COOKIE);
  setLogin(res, opened.token, 'admin');              // ends when the browser is closed
  return res;
});
