import { NextResponse } from 'next/server';
import { z } from 'zod';
import { one, transaction } from '@/server/db.ts';
import { ApiError, brokenRule } from '@/server/errors.ts';
import { connection, slowDown } from '@/server/limits.ts';
import { personFields } from '@/server/members.ts';
import { hashPassword, passwordProblem } from '@/server/password.ts';
import { route } from '@/server/route.ts';
import { setLogin, startSession } from '@/server/session.ts';

const body = z.strictObject({ fullName: personFields.fullName, mobile: personFields.mobile, email: z.email('Type a correct email.').max(200).toLowerCase().optional(), password: z.string().max(200) });

/** Creates a customer account. The mobile number is the login. */
export const POST = route({ who: 'everyone', body }, async ({ body, ip, device }) => {
  await slowDown('register', connection(ip));
  const problem = passwordProblem(body.password, [body.mobile], 8);
  if (problem) throw new ApiError(400, 'WEAK_PASSWORD', problem);
  const hash = await hashPassword(body.password);
  try {
    const token = await transaction(async db => {
      const login = (await one<{ id: number }>(db, `INSERT INTO logins (kind, login_name, password_hash) VALUES ('customer', $1, $2) RETURNING id`, [body.mobile, hash]))!;
      await db.query('INSERT INTO customers (login_id, full_name, mobile, email) VALUES ($1, $2, $3, $4)', [login.id, body.fullName, body.mobile, body.email ?? null]);
      return startSession(db, login.id, 'customer', device, ip);
    });
    const res = NextResponse.json({ kind: 'customer', name: body.fullName });
    setLogin(res, token, 'customer');
    return res;
  } catch (e) {
    if (brokenRule(e) === 'logins_kind_login_name_key') throw new ApiError(409, 'MOBILE_USED', 'This mobile number already has an account. Please log in.');
    throw e;
  }
});
