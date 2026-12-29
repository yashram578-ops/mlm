import { NextResponse } from 'next/server';
import { z } from 'zod';
import { findProblems } from '@/server/health.ts';
import { route } from '@/server/route.ts';

/**
 * For the monitoring service. Without "check" it says 503 only when the website cannot work.
 * With "?check=all" it also says 503 for a stopped worker, waiting work, an old backup or a full disk.
 */
export const GET = route({ who: 'everyone', query: z.object({ check: z.literal('all').optional() }) }, async ({ query }) => {
  const problems = await findProblems().catch(() => ['database_down' as const]), down = problems.includes('database_down' as never);
  return NextResponse.json({ ok: !problems.length, problems }, { status: down || (query.check && problems.length) ? 503 : 200 });
});
