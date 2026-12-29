// SMS and email go out through a company that the client still has to choose. Every company has its own way, so only this
// file changes then. Until its address and key are in the server's settings, that channel is off and nothing is sent.
export type Channel = 'sms' | 'email';
const setting = (c: Channel) => c === 'sms' ? { url: process.env.SMS_API, key: process.env.SMS_KEY } : { url: process.env.EMAIL_API, key: process.env.EMAIL_KEY };
export const ready = (c: Channel): boolean => { const s = setting(c); return Boolean(s.url && s.key); };

type Result = { ok: true; id: string | null } | { ok: false; again: boolean; reason: string };
/** "again" means that a later try can work, for example when the other company is busy. The id lets them refuse the same message twice. */
export async function send(c: Channel, m: { id: number; to: string; subject: string | null; text: string; approvalId: string | null }): Promise<Result> {
  const { url, key } = setting(c);
  try {
    const res = await fetch(url!, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(c === 'sms' ? { id: `almighty-${m.id}`, to: `91${m.to}`, text: m.text, templateId: m.approvalId } : { id: `almighty-${m.id}`, to: m.to, subject: m.subject, text: m.text }) });
    const answer = await res.json().catch(() => null) as { id?: unknown; error?: unknown } | null;
    if (res.ok) return { ok: true, id: answer?.id === undefined ? null : String(answer.id).slice(0, 100) };
    return { ok: false, again: res.status === 429 || res.status === 408 || res.status >= 500, reason: `${res.status} ${typeof answer?.error === 'string' ? answer.error : ''}`.trim() };
  } catch { return { ok: false, again: true, reason: 'No answer' }; }
}
