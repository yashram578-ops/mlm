import { NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/server/db.ts';
import { route } from '@/server/route.ts';
import { setLanguage } from '@/server/session.ts';

const body = z.strictObject({ language: z.enum(['en', 'hi', 'gu']) });

export const POST = route({ who: 'everyone', body, beforePasswordChange: true, whileSwitched: true }, async ({ actor, body }) => {
  if (actor?.memberId && !actor.switchAdminId) await pool.query('UPDATE members SET language = $2 WHERE id = $1', [actor.memberId, body.language]);
  const res = NextResponse.json({ language: body.language });
  setLanguage(res, body.language);
  return res;
});
