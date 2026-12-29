import { NextResponse } from 'next/server';
import { pool } from '@/server/db.ts';
import { ApiError } from '@/server/errors.ts';
import { slowDown } from '@/server/limits.ts';
import { downloadPermission, reportFile, reportQuery, reportStaff, showReport } from '@/server/reports.ts';
import { route } from '@/server/route.ts';
import { can } from '@/server/session.ts';

/** On the screen page by page, or with ?format=csv as one file for Excel. Every download is in the activity log. */
export const GET = route({ who: reportStaff, query: reportQuery }, async ({ params, query, actor, audit }) => {
  const name = params.name!, mobile = can(actor, 'members:view');
  if (!query.format) return showReport(name, query, mobile);
  if (!can(actor, downloadPermission(name))) throw new ApiError(403, 'NOT_ALLOWED', 'You do not have access to this.');
  await slowDown('report', actor.loginId);
  const f = await reportFile(name, query, mobile, q => audit(pool, { action: 'report_downloaded', entity: 'report', entityId: name, new: { from: q.from, to: q.to, kind: name === 'transactions' ? q.kind : undefined, type: q.type, status: q.status, team: q.team, income: q.income, member: q.member } }));
  return new NextResponse(f.body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.fileName}"` } });
});
