import { useEffect, useState } from 'react';
import { ActionForm } from '@/components/ActionForm/ActionForm.tsx';
import { Button } from '@/components/Button/Button.tsx';
import { ApiProblem, problemText } from '@/lib/api.ts';
import { usePanel } from '../shell/AdminPanel.tsx';
import type { AnyList } from './lists/index.ts';
import { NO_VALUES, type Done, type WorkAction } from './types.ts';
import styles from './WorkDrawer.module.css';

type Props = { list: AnyList; row: unknown; open: boolean; onToggle: () => void; onDone: (done: Done<unknown>) => void; onReload: () => void };

export function WorkLine({ list, row, open, onToggle, onDone, onReload }: Props) {
  const { title, under, mark } = list.line(row);
  return (
    <li className={open ? styles.open : undefined}>
      <button type="button" className={styles.line} aria-expanded={open} onClick={onToggle}>
        <b>{title}</b>{mark && <span className={`${styles.mark} ${styles[mark.color]}`}>{mark.text}</span>}<small>{under}</small>
      </button>
      {open && <Opened list={list} row={row} onDone={onDone} onReload={onReload} />}
    </li>
  );
}

/** The details of one line, and what can be done with it. */
function Opened({ list, row, onDone, onReload }: Omit<Props, 'open' | 'onToggle'>) {
  const { can } = usePanel(), [more, setMore] = useState<unknown>(), [ready, setReady] = useState(!list.open), [problem, setProblem] = useState('');
  const [chosen, setChosen] = useState<string>(), [requestId, setRequestId] = useState(''), [busy, setBusy] = useState(false), [changed, setChanged] = useState(false);
  useEffect(() => {
    let here = true;
    list.open?.(row).then(m => { if (here) { setMore(m); setReady(true); } }, e => { if (here) setProblem(problemText(e)); });
    return () => { here = false; };
    // Not again when the line changes: its details stay the same.
  }, [list]);

  if (!ready) return <div className={styles.details}>{problem ? <p className={styles.problem} role="alert">{problem}</p> : <p className={styles.wait} role="status">Opening the details</p>}</div>;
  const actions = list.actions(row, more).filter(a => can(a.access)), action = actions.find(a => a.label === chosen);
  const start = (a: WorkAction<unknown>) => { const id = crypto.randomUUID(); setProblem(''); setRequestId(id); if (a.form) setChosen(a.label); else void now(a, id); };
  /** Someone else was faster, so the list is not right any more. */
  const failed = (e: unknown) => { if (e instanceof ApiProblem && (e.status === 409 || e.status === 404)) setChanged(true); };
  async function now(a: WorkAction<unknown>, id: string) {
    setBusy(true);
    try { onDone(await a.run(NO_VALUES, id)); } catch (e) { failed(e); setProblem(problemText(e)); } finally { setBusy(false); }
  }

  return (
    <div className={styles.details}>
      <dl>{list.details(row, more).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value ?? 'Not known'}</dd></div>)}</dl>
      {action?.form
        ? <ActionForm {...action.form} confirm={action.form.confirm ?? action.label} onBack={() => setChosen(undefined)}
            onConfirm={async v => { try { const done = await action.run(v, requestId); setChosen(undefined); onDone(done); } catch (e) { failed(e); throw e; } }} />
        : actions.length > 0 && <div className={styles.actions}>{actions.map(a => <Button key={a.label} look={a.look ?? 'main'} disabled={busy} onClick={() => start(a)}>{a.label}</Button>)}</div>}
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      {changed && <div className={styles.actions}><Button look="link" onClick={onReload}>Open the list again</Button></div>}
    </div>
  );
}
