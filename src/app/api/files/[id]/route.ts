import { NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/server/db.ts';
import { openFile } from '@/server/files.ts';
import { route } from '@/server/route.ts';

/** Product photos are for everyone. Private papers open only for their owner and for staff with permission. */
export const GET = route({ who: 'everyone', query: z.object({ size: z.literal('small').optional() }) }, async ({ actor, id, query, audit }) => {
  const f = await openFile(actor, id, query.size === 'small');
  if (f.isPrivate && !f.isOwn) await audit(pool, { action: 'private_file_opened', entity: 'file', entityId: id, new: { purpose: f.purpose } });
  return new NextResponse(new Uint8Array(f.data), { headers: {
    'Content-Type': f.type, 'Content-Length': String(f.data.length), 'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': f.type === 'application/pdf' ? `attachment; filename="document-${id}.pdf"` : 'inline',
    // A photo never changes: a new photo gets a new number. So the phone keeps it and does not ask again.
    'Cache-Control': f.isPrivate ? 'no-store' : 'public, max-age=31536000, immutable',
  } });
});
