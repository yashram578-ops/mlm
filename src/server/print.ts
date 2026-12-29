/** Makes any text safe to put in a page. */
export const safe = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
/** 1,23,456.50 */
export const rupees = (paise: number) => (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 });
export const amountCell = (paise: number) => `<td class="n">${rupees(paise)}</td>`;

/** A finished page. The browser prints it, or saves it as a PDF. */
export const printPage = (title: string, body: string, language = 'en') => `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(title)}</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#000}h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:20px 0 8px}.two{display:flex;gap:32px;flex-wrap:wrap;margin-bottom:16px}.two>div{flex:1 1 240px}
.wide{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:6px;text-align:left}.n{text-align:right;white-space:nowrap}@page{margin:12mm}@media print{body{margin:0}}</style></head><body>
${body}</body></html>`;
