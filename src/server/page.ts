import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { Permission } from './permissions.ts';
import { COOKIE, findActor } from './session.ts';

/** What the pages may know about the admin who is logged in. */
export type Staff = { name: string; email: string | null; isSuper: boolean; access: Permission[] };

/** The person who opens this page. Asked once for each page, also when more parts need it. */
export const visitor = cache(async () => findActor((await cookies()).get(COOKIE)?.value));

/**
 * Every page of the admin panel starts here. Without a login it opens the login page, and with a one-time password the
 * page to set an own one. Each API checks the access again, so this only decides which page is shown.
 */
export async function staffForPage(): Promise<Staff> {
  const actor = await visitor();
  if (actor?.kind !== 'admin') redirect('/admin/login');
  if (actor.mustChangePassword) redirect('/admin/set-password');
  return { name: actor.name, email: actor.email, isSuper: actor.isSuper, access: actor.permissions };
}
