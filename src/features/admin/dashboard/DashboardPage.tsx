'use client';
import { Button } from '@/components/Button/Button.tsx';
import { Notice } from '@/components/Notice/Notice.tsx';
import { clock } from '@/lib/format.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import { PanelPage } from '../shell/PanelPage.tsx';
import { BusinessCard } from './BusinessCard.tsx';
import styles from './DashboardPage.module.css';
import { LatestPayouts } from './LatestPayouts.tsx';
import { MembersCard } from './MembersCard.tsx';
import { SalesCard } from './SalesCard.tsx';
import { WaitingWork } from './WaitingWork.tsx';
import { Welcome } from './Welcome.tsx';

export function DashboardPage() {
  const { staff, can, dashboard: d, dashboardProblem, reload } = usePanel();
  if (!can('dashboard:view')) return <PanelPage title="Dashboard"><p className={styles.message}>You do not have access to this. Choose a page in the menu.</p></PanelPage>;
  if (!d) return (
    <PanelPage title="Dashboard">
      {dashboardProblem ? <div className={styles.message}><Notice kind="bad">{dashboardProblem}</Notice><Button onClick={reload}>Try again</Button></div> : <Loading />}
    </PanelPage>
  );
  const counted = `Counted at ${clock(d.at)}`;
  return (
    <PanelPage title="Dashboard" note={counted}>
      <Welcome name={staff.name} at={d.at} note={counted} />
      <WaitingWork />
      {(d.members || d.retailSales || d.memberSales) && (
        <div className={styles.pair}>
          {d.members && <MembersCard members={d.members} />}
          {(d.retailSales || d.memberSales) && <SalesCard retail={d.retailSales} members={d.memberSales} />}
        </div>
      )}
      {d.business && <BusinessCard business={d.business} />}
      {d.latestPayouts && d.latestPayouts.length > 0 && <LatestPayouts runs={d.latestPayouts} />}
    </PanelPage>
  );
}

const Loading = () => <div role="status" aria-label="Opening the dashboard"><div className={`${styles.block} ${styles.top}`} /><div className={styles.blocks}><div className={styles.block} /><div className={styles.block} /><div className={styles.block} /></div></div>;
