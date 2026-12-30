'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/Button/Button.tsx';
import { Drawer } from '@/components/Drawer/Drawer.tsx';
import { Notice } from '@/components/Notice/Notice.tsx';
import { problemText } from '@/lib/api.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import { LISTS } from './lists/index.ts';
import type { Done, WorkKey } from './types.ts';
import { WorkLine } from './WorkLine.tsx';
import styles from './WorkDrawer.module.css';

/** One list of waiting work. A tap opens a line, and everything about it can be done here. */
export function WorkDrawer({ work, onClose }: { work: WorkKey; onClose: () => void }) {
  const list = LISTS[work], { counts, workDone } = usePanel();
  const [rows, setRows] = useState<unknown[]>(), [next, setNext] = useState<unknown>(), [open, setOpen] = useState<string>(), [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(''), [message, setMessage] = useState<{ text: string; bad?: boolean }>();

  const load = useCallback(async (from?: unknown) => {
    setBusy(true); setProblem('');
    try { const page = await list.load(from); setRows(r => from && r ? [...r, ...page.rows] : page.rows); setNext(page.next ?? undefined); }
    catch (e) { setProblem(problemText(e)); } finally { setBusy(false); }
  }, [list]);
  useEffect(() => { void load(); }, [load]);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function finish(id: string, done: Done<unknown>) {
    clearTimeout(timer.current); setMessage({ text: done.message, bad: done.bad }); timer.current = setTimeout(() => setMessage(undefined), 6000);
    setRows(r => r?.flatMap(row => list.line(row).id !== id ? [row] : done.row ? [done.row] : []));
    if (!done.row) { setOpen(undefined); workDone(work, -1); }
    if (done.adds) workDone(done.adds, 1);
  }

  return (
    <Drawer title={list.title} under={list.where} count={rows && !next ? rows.length : counts[work]} onClose={onClose}>
      {message && <Notice kind={message.bad ? 'bad' : 'good'} look="bar">{message.text}</Notice>}
      {problem && <Notice kind="bad" look="bar">{problem}</Notice>}
      {!rows && !problem && <p className={styles.empty} role="status">Opening the list</p>}
      {rows?.length === 0 && !next && <p className={styles.empty}>No work is waiting. Well done.</p>}
      {rows && (rows.length > 0 || next !== undefined) && (
        <ul className={styles.list}>
          {rows.map(row => { const { id } = list.line(row); return <WorkLine key={id} list={list} row={row} open={open === id} onToggle={() => setOpen(open === id ? undefined : id)} onDone={d => finish(id, d)} onReload={() => { setOpen(undefined); void load(); }} />; })}
          {next !== undefined && <li className={styles.more}><Button look="plain" busy={busy} onClick={() => load(next)}>Show 50 more</Button></li>}
        </ul>
      )}
      {!rows && problem && <div className={styles.more}><Button look="plain" onClick={() => load()}>Try again</Button></div>}
    </Drawer>
  );
}
