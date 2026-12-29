import { NextResponse } from 'next/server';
import { bankFile, bankFileBody } from '@/server/payouts.ts';
import { route } from '@/server/route.ts';

/** POST and not GET, because making a file marks the payouts as sent. */
export const POST = route({ who: 'payouts:export', body: bankFileBody }, async ({ actor, id, body, audit }) => {
  const f = await bankFile(id, body.fileId, actor.adminId, audit);
  return new NextResponse(f.csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="payout-${id}-file-${f.fileNo}.csv"`, 'X-File-Id': String(f.id) } });
});
