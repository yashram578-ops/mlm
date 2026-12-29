export type Column = { key: string; title: string; as: 'text' | 'number' | 'money' | 'day' | 'time' };

export const quoted = (v: string) => /[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
/** Excel runs text that starts with = + - or @ as a formula. The sign ' in front makes it plain text again. */
const plain = (v: string) => quoted(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const indiaTime = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function cell(v: unknown, as: Column['as']): string {
  if (v === null || v === undefined) return '';
  if (as === 'money') return ((v as number) / 100).toFixed(2);
  if (as === 'number' || as === 'day') return String(v);
  return as === 'time' ? indiaTime.format(v as Date).replace(',', '') : plain(String(v));
}
export const line = (cells: string[]) => cells.join(',') + '\r\n';
/** The sign at the start tells Excel that the file has letters of every language. */
export const headLine = (columns: Column[]) => '\ufeff' + line(columns.map(c => plain(c.title)));
export const dataLine = (columns: Column[], row: Record<string, unknown>) => line(columns.map(c => cell(row[c.key], c.as)));
