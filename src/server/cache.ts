type Saved = { until: number; value: Promise<unknown> };
const store = globalThis as typeof globalThis & { almightyCache?: Map<string, Saved> };
const saved = store.almightyCache ??= new Map<string, Saved>();

/** Keeps an answer in memory for a short time. Many people asking together wait for one database request. */
export function remember<T>(name: string, seconds: number, load: () => Promise<T>): Promise<T> {
  const old = saved.get(name);
  if (old && old.until > Date.now()) return old.value as Promise<T>;
  const value = load();
  saved.set(name, { until: Date.now() + seconds * 1000, value });
  value.catch(() => { if (saved.get(name)?.value === value) saved.delete(name); });     // a failed answer is not kept
  return value;
}
/** After a change. Other web servers follow when their own time is over. */
export const forget = (name: string) => { saved.delete(name); };
