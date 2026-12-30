/** Money, numbers and dates, the same on every page. Dates are always shown in Indian time. */
const ZONE = 'Asia/Kolkata';
const whole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }), exact = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const number = (n: number) => whole.format(n);
/** 224050 paise is ₹2,240.50, and 224000 paise is ₹2,240. */
export const rupees = (paise: number) => `${paise < 0 ? '−' : ''}₹${(paise % 100 ? exact : whole).format(Math.abs(paise) / 100)}`;
/** What somebody typed, such as "₹2,260", in paise. */
export const paiseFrom = (text: string) => { const t = text.replace(/[₹,\s]/g, ''); return /^\d{1,10}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : undefined; };

type When = string | number | Date;
const part = (options: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, ...options }); return (v: When) => f.format(new Date(v)); };
const dayMonth = part({ day: 'numeric', month: 'long' }), dayMonthYear = part({ day: 'numeric', month: 'long', year: 'numeric' }), month = part({ month: 'long' }), monthYear = part({ month: 'long', year: 'numeric' }), monthShort = (v: When) => month(v).slice(0, 3);
const hours = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hour12: true }), hour24 = part({ hour: '2-digit', hourCycle: 'h23' });
/** 4:15 PM */
export const clock = (v: When) => hours.format(new Date(v)).replace(/\s/g, ' ');
/** 9 January 2027, 11:10 AM */
export const dateTime = (v: When) => `${dayMonthYear(v)}, ${clock(v)}`;
export { dayMonth, dayMonthYear, month, monthYear, monthShort };
export const greeting = (v: When) => { const h = Number(hour24(v)); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
/** Week 4 to 10 January · Week 28 December to 3 January · Month December */
export const periodName = (p: { kind: string; from: string; to: string }) =>
  p.kind === 'month' ? `Month ${month(p.from)}` : `Week ${month(p.from) === month(p.to) ? Number(p.from.slice(8, 10)) : dayMonth(p.from)} to ${dayMonth(p.to)}`;
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export const initials = (name: string) => name.trim().split(/\s+/).filter((_, i, all) => i === 0 || i === all.length - 1).map(w => w[0]?.toUpperCase()).join('');
