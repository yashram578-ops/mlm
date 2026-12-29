import { z } from 'zod';
import { uploadFile } from '@/server/files.ts';
import { slowDown } from '@/server/limits.ts';
import { route } from '@/server/route.ts';

/** The body is the file itself. Who may upload depends on what it is for. */
export const POST = route({ who: 'loggedIn', query: z.object({ purpose: z.enum(['product', 'content', 'proof', 'kyc']) }) }, async ({ req, actor, query }) => {
  await slowDown('upload', actor.loginId);
  return { file: await uploadFile(actor, query.purpose, req) };
});
