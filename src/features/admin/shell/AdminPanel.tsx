'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Notice } from '@/components/Notice/Notice.tsx';
import { LOGGED_OUT, api, problemText } from '@/lib/api.ts';
import { takeMessage } from '@/lib/message.ts';
import type { Staff } from '@/server/page.ts';
import type { Permission } from '@/server/permissions.ts';
import type { Dashboard } from '../dashboard/types.ts';
import { WorkDrawer } from '../work/WorkDrawer.tsx';
import type { WorkKey } from '../work/types.ts';
import { countWork, type Counts } from '../work/count.ts';
import { Menu } from './Menu.tsx';
import { MENU } from './menu.ts';
import { PasswordDrawer } from './PasswordDrawer.tsx';
import { Rail } from './Rail.tsx';
import styles from './AdminPanel.module.css';

type Panel = {
  staff: Staff; can: (access: Permission | 'super') => boolean;
  /** The numbers of the dashboard, counted at most once a minute by the server. The menu shows some of them too. */
  dashboard: Dashboard | undefined; dashboardProblem: string; reload: () => Promise<void>;
  /** The work that waits now, with what was finished here a moment ago. */
  counts: Counts; workDone: (key: WorkKey, change: number) => void;
  openWork: (key: WorkKey) => void; openPassword: () => void;
  say: (text: string, kind?: 'good' | 'bad') => void; notReady: () => void;
};
const PanelContext = createContext<Panel | null>(null);
export function usePanel(): Panel { const p = useContext(PanelContext); if (!p) throw new Error('usePanel is only for the pages of the admin panel'); return p; }

const groupOf = (path: string) => Math.max(0, MENU.findIndex(g => g.items.some(i => i.href === path || (i.href && i.href !== '/admin' && path.startsWith(`${i.href}/`)))));
/** Below this width the menu opens over the page. The same number is in the style files. */
const SMALL = '(max-width: 1359px)';

/** Everything around a page: the groups on the left, the menu, the side panel and the short messages. */
export function AdminPanel({ staff, children }: { staff: Staff; children: React.ReactNode }) {
  const path = usePathname(), [group, setGroup] = useState(() => groupOf(path)), [menuOpen, setMenuOpen] = useState(false);
  const [drawer, setDrawer] = useState<WorkKey | 'password'>(), [toast, setToast] = useState<{ text: string; kind: 'good' | 'bad' }>();
  const [dashboard, setDashboard] = useState<Dashboard>(), [dashboardProblem, setProblem] = useState(''), [changes, setChanges] = useState<{ key: WorkKey; by: number; at: number }[]>([]);
  const can = useCallback((access: Permission | 'super') => staff.isSuper || (access !== 'super' && staff.access.includes(access)), [staff]);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string, kind: 'good' | 'bad' = 'good') => { clearTimeout(timer.current); setToast({ text, kind }); timer.current = setTimeout(() => setToast(undefined), 5000); }, []);

  const reload = useCallback(async () => {
    if (!can('dashboard:view')) return;
    try {
      const d = await api.get<Dashboard>('admin/dashboard');
      setDashboard(d); setProblem('');
      setChanges(c => c.filter(x => x.at > Date.parse(d.at)));       // the server has counted the older ones itself
    } catch (e) { setProblem(problemText(e)); }
  }, [can]);

  // No counting in the background: every request would keep a forgotten computer logged in.
  const counted = useRef(0); useEffect(() => { counted.current = dashboard ? Date.parse(dashboard.at) : 0; }, [dashboard]);
  useEffect(() => {
    void reload();
    const back = () => { if (document.visibilityState === 'visible' && counted.current && Date.now() - counted.current > 60_000) void reload(); };
    const out = () => window.location.replace('/admin/login?quiet');
    document.addEventListener('visibilitychange', back); window.addEventListener(LOGGED_OUT, out);
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener(LOGGED_OUT, out); };
  }, [reload]);
  useEffect(() => { const text = takeMessage(); if (text) say(text); }, [say]);
  useEffect(() => { setGroup(groupOf(path)); setMenuOpen(false); }, [path]);

  const closeMenu = useCallback(() => { setMenuOpen(false); if (window.matchMedia(SMALL).matches) setGroup(groupOf(path)); }, [path]);
  useEffect(() => {
    if (!menuOpen) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [menuOpen, closeMenu]);
  function chooseGroup(i: number) {
    if (!window.matchMedia(SMALL).matches) { setGroup(i); return; }
    if (menuOpen && group === i) closeMenu(); else { setGroup(i); setMenuOpen(true); }
  }

  const counts = useMemo(() => countWork(dashboard?.pending, changes), [dashboard, changes]);
  const panel = useMemo<Panel>(() => ({
    staff, can, dashboard, dashboardProblem, reload, counts, say,
    workDone: (key, by) => setChanges(c => [...c, { key, by, at: Date.now() }]),
    openWork: key => { closeMenu(); setToast(undefined); setDrawer(key); },
    openPassword: () => { closeMenu(); setToast(undefined); setDrawer('password'); },
    notReady: () => { closeMenu(); say('This page is not made yet.', 'bad'); },
  }), [staff, can, dashboard, dashboardProblem, reload, counts, say, closeMenu]);

  return (
    <PanelContext value={panel}>
      <div className={styles.panel} inert={drawer !== undefined}>
        <Rail group={group} onChoose={chooseGroup} />
        <Menu group={group} open={menuOpen} path={path} onClose={closeMenu} />
        {children}
      </div>
      {drawer === 'password' ? <PasswordDrawer onClose={() => setDrawer(undefined)} /> : drawer && <WorkDrawer key={drawer} work={drawer} onClose={() => setDrawer(undefined)} />}
      {toast && <Notice kind={toast.kind} look="toast">{toast.text}</Notice>}
    </PanelContext>
  );
}
