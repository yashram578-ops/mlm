import type { Metadata, Viewport } from 'next';
import '@/styles/admin.css';

export const metadata: Metadata = { title: { template: 'Almighty admin: %s', default: 'Almighty admin' }, robots: { index: false, follow: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#4A1D8C' };

/** The admin panel is in English only. The store and the member portal get their own layout. */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
