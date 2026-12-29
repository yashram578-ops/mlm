// The background worker. It runs beside the website. Run: npm run worker
import { setTimeout as wait } from 'node:timers/promises';
import { blockExpiredReds, countTeams, forgetOldTries } from '../src/server/background.ts';
import { pool } from '../src/server/db.ts';
import { saveHeartbeat } from '../src/server/health.ts';
import { prepareIncome } from '../src/server/income.ts';
import { forgetOldMessages, makeMessages, planNewsletters, planReminders, sendWaiting } from '../src/server/messages.ts';
import { checkWaitingPayments, closeLateOrders } from '../src/server/payments.ts';

const MINUTE = 60_000, stop = new AbortController();
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => stop.abort());

// Only one worker may work at a time. A second one waits here until the first one ends.
const guard = await pool.connect();
guard.on('error', () => { console.error('The worker lost the database and stops.'); process.exit(1); });
while (!stop.signal.aborted && !(await guard.query(`SELECT pg_try_advisory_lock(hashtextextended('worker', 0)) AS mine`)).rows[0].mine) await wait(5000, undefined, { signal: stop.signal }).catch(() => {});

let listMade = 0;
// After a long job the worker rests longer, so a very big tree never keeps the database busy.
let listEvery = 10 * MINUTE;
type Job = { name: string; every: number; next: number; failed?: number; work: () => Promise<unknown> };
const jobs: Job[] = [
  { name: 'block expired Red members', every: 10 * MINUTE, next: 0, work: blockExpiredReds },
  { name: 'count the teams', every: MINUTE, next: 0, work: async () => { const start = Date.now(), order = start - listMade >= listEvery; await countTeams(order); if (order) { listMade = Date.now(); listEvery = Math.max(10 * MINUTE, 60 * (listMade - start)); } } },
  { name: 'close orders that are not paid', every: 2 * MINUTE, next: 0, work: closeLateOrders },
  { name: 'ask Razorpay about waiting payments', every: 3 * MINUTE, next: 0, work: checkWaitingPayments },
  { name: 'prepare weekly and monthly income', every: MINUTE, next: 0, work: async () => { const r = await prepareIncome(); if (r) console.log(`Income of the ${r.kind} ${r.from} to ${r.to} is ready to be checked.`); } },
  { name: 'forget old tries', every: 60 * MINUTE, next: 0, work: forgetOldTries },
  { name: 'forget old messages', every: 24 * 60 * MINUTE, next: 0, work: forgetOldMessages },
];
// Messages run beside the other jobs, so an order message never waits for a long income calculation.
const messages: Job[] = [
  { name: 'plan the reminders of today', every: 10 * MINUTE, next: 0, work: () => planReminders() },
  { name: 'plan the newsletters', every: 5 * MINUTE, next: 0, work: planNewsletters },
  { name: 'make the messages', every: 2000, next: 0, work: () => makeMessages() },
];
const outside: Job[] = [{ name: 'send SMS and email', every: 2000, next: 0, work: () => sendWaiting() }];
console.log('The worker is running.');
// Every 30 seconds it says that it is alive. The health API reads this, so we hear about it when the worker has stopped.
const alive = () => saveHeartbeat([...jobs, ...messages, ...outside].filter(j => (j.failed ?? 0) >= 3).map(j => j.name)).catch(e => console.error('the heartbeat failed', e));
await alive();
const heart = setInterval(alive, 30_000);
/** "rest" is how much longer than the work itself it rests. */
async function run(list: Job[], rest: number) {
  while (!stop.signal.aborted) {
    for (const job of list) {
      if (stop.signal.aborted || Date.now() < job.next) continue;
      const start = Date.now();
      try { await job.work(); job.failed = 0; } catch (e) { job.failed = (job.failed ?? 0) + 1; console.error(`${job.name} failed`, e); }      // tried again next time
      job.next = Date.now() + Math.max(job.every - (Date.now() - start), rest * (Date.now() - start));
    }
    await wait(1000, undefined, { signal: stop.signal }).catch(() => {});
  }
}
await Promise.all([run(jobs, 5), run(messages, 0), run(outside, 0)]);
clearInterval(heart);
guard.release();
await pool.end();
console.log('The worker has stopped.');
