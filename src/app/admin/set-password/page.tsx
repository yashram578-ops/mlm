import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SetPasswordPage } from '@/features/admin/auth/SetPasswordPage.tsx';
import { visitor } from '@/server/page.ts';

export const metadata: Metadata = { title: 'Set your own password' };

/** Only after a one-time password. Later the password is changed with "My password" at the top of the panel. */
export default async function Page() {
  const actor = await visitor();
  if (actor?.kind !== 'admin') redirect('/admin/login');
  if (!actor.mustChangePassword) redirect('/admin');
  return <SetPasswordPage />;
}
