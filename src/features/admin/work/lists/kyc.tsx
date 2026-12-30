import { api } from '@/lib/api.ts';
import { dateTime, dayMonthYear, firstName } from '@/lib/format.ts';
import type { Detail, WorkList } from '../types.ts';
import { TYPES } from './words.ts';

type Request = { id: number; sentAt: string; code: string; name: string; mobile: string; type: string };
type Person = { id: number; code: string; name: string };
type Papers = {
  dateOfBirth: string; pan: string; aadhaar: string; bankHolder: string; bankName: string; bankAccount: string; ifsc: string; bankNameMatches: boolean; nomineeName: string | null; nomineeRelation: string | null;
  panFileId: number | null; aadhaarFrontFileId: number | null; aadhaarBackFileId: number | null; passbookFileId: number | null; accountsWithSamePan: Person[]; otherPeopleWithSameBankAccount: Person[];
};
const PARTS = [['pan', 'PAN'], ['aadhaar', 'Aadhaar'], ['bank', 'Bank'], ['nominee', 'Nominee']] as const;
const photo = (id: number | null, name: string) => id && <a key={name} href={`/api/files/${id}`} target="_blank" rel="noreferrer">{name}</a>;
const people = (list: Person[]) => list.map(p => `${p.name} (${p.code})`).join(', ');

/** Opening a line shows the full numbers and the photos. The server writes every opening in the activity log. */
export const kyc: WorkList<Request, Papers> = {
  title: 'KYC to check', where: 'KYC Approval, tab Pending',
  load: async from => { const a = await api.get<{ requests: Request[]; next: number | null }>('admin/kyc', { status: 'pending', from }); return { rows: a.requests, next: a.next }; },
  line: r => ({ id: String(r.id), title: r.name, under: r.code }),
  open: async r => (await api.get<{ request: Papers }>(`admin/kyc/${r.id}`)).request,
  details: (r, p) => [
    ['Sent on', dateTime(r.sentAt)], ['Type', TYPES[r.type]], ['Mobile', r.mobile], ['Date of birth', dayMonthYear(p.dateOfBirth)],
    ['PAN', <>{p.pan} {photo(p.panFileId, 'See the photo')}</>], ['Aadhaar', <>{p.aadhaar.replace(/(\d{4})(?=\d)/g, '$1 ')} {photo(p.aadhaarFrontFileId, 'Front')} {photo(p.aadhaarBackFileId, 'Back')}</>],
    ['Bank account', <>{p.bankAccount}, {p.ifsc}, {p.bankName} {photo(p.passbookFileId, 'See the photo')}</>], ['Name in the bank', p.bankNameMatches ? p.bankHolder : `${p.bankHolder}. This is not the same name. Please check.`],
    ...(p.nomineeName ? [['Nominee', `${p.nomineeName}, ${p.nomineeRelation}`]] as Detail[] : []),
    ...(p.accountsWithSamePan.length ? [['Same PAN', people(p.accountsWithSamePan)]] as Detail[] : []),
    ...(p.otherPeopleWithSameBankAccount.length ? [['Same bank account', `${people(p.otherPeopleWithSameBankAccount)}. Another PAN. Please check.`]] as Detail[] : []),
  ],
  actions: r => [
    {
      label: 'Approve', access: 'kyc:approve', form: { title: `Approve the KYC of ${r.name}?`, text: `${firstName(r.name)} gets a message.`, confirm: 'Yes, approve', back: 'Look again' },
      run: async () => { await api.post(`admin/kyc/${r.id}/decide`, { decision: 'approve' }); return { message: `Approved. ${firstName(r.name)} gets a message.` }; },
    },
    {
      label: 'Reject', look: 'plain', access: 'kyc:approve',
      form: {
        title: 'What is wrong?', confirm: 'Reject and tell the member', back: 'Look again', fields: [...PARTS.map(([name, label]) => ({ name, label, as: 'tick' as const })), { name: 'why', label: 'Tell the member what to do', as: 'long' }],
        check: v => !PARTS.some(([p]) => v.ticked(p)) ? 'Choose what is wrong.' : v.text('why').length < 3 ? 'Tell the member what to do.' : undefined,
      },
      run: async v => { await api.post(`admin/kyc/${r.id}/decide`, { decision: 'reject', reason: v.text('why'), wrongParts: PARTS.map(([p]) => p).filter(p => v.ticked(p)) }); return { message: `Rejected. ${firstName(r.name)} gets a message with your words.` }; },
    },
  ],
};
