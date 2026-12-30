import { AdminPanel } from '@/features/admin/shell/AdminPanel.tsx';
import { staffForPage } from '@/server/page.ts';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  return <AdminPanel staff={await staffForPage()}>{children}</AdminPanel>;
}
