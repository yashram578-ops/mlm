/** A message that is shown after the next page has opened. */
const KEY = 'almighty-message';
export function keepMessage(text: string): void { try { sessionStorage.setItem(KEY, text); } catch { /* no storage in this browser */ } }
export function takeMessage(): string | null { try { const t = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return t; } catch { return null; } }
