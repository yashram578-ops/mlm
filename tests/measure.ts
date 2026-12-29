/** Sends requests without a pause and prints how long they took. */
export async function measure(name: string, limit: number, people: number, seconds: number, work: () => Promise<{ status: number; code?: string }>) {
  const t: number[] = [], bad = new Map<string, number>(); const end = performance.now() + seconds * 1000;
  await Promise.all(Array.from({ length: people }, async () => { while (performance.now() < end) { const a = performance.now(); const r = await work(); t.push(performance.now() - a); if (r.status !== 200) bad.set(r.code ?? String(r.status), (bad.get(r.code ?? String(r.status)) ?? 0) + 1); } }));
  t.sort((x, y) => x - y); const slow = t[Math.floor(t.length * .95)]!;
  console.log(`${slow <= limit && !bad.size ? 'ok  ' : 'LOOK'} ${name.padEnd(36)} ${String(people).padStart(3)} people | ${String(Math.round(t.length / seconds)).padStart(5)}/s | usual ${t[t.length >> 1]!.toFixed(0)} ms | 95% under ${slow.toFixed(0)} ms | worst ${t.at(-1)!.toFixed(0)} | limit ${limit} ms | errors ${JSON.stringify([...bad])}`);
}
