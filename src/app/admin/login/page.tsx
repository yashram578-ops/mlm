import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginPage } from '@/features/admin/auth/LoginPage.tsx';
import { visitor } from '@/server/page.ts';

export const metadata: Metadata = { title: 'Staff login' };

export default async function Page({ searchParams }: { searchParams: Promise<{ quiet?: string }> }) {
  if ((await visitor())?.kind === 'admin') redirect('/admin');
  return <LoginPage loggedOut={(await searchParams).quiet !== undefined} />;
}
