import { monthEarnings, payoutLines } from './earnings.ts';
import { one, pool, rows } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { amountCell as money, printPage, rupees, safe } from './print.ts';
import { savedSettings } from './shop-settings.ts';

// Papers a member can print or save as a PDF. The Hindi and Gujarati must be read once by someone who speaks them.
// The client must give the final text of the welcome letter.
const EN = {
  memberId: 'Member ID', name: 'Name', pan: 'PAN', joined: 'Joined on', sponsor: 'Brought in by',
  statement: 'Statement for', income: 'Income', period: 'Week or month', kind: 'Income', count: 'Number', amount: 'Amount (₹)', total: 'Total', nothing: 'No approved income in this month.',
  payouts: 'Payouts', earned: 'Earned (₹)', before: 'Held before (₹)', tds: 'TDS (₹)', card: 'Nano card (₹)', charge: 'Admin charge (₹)', net: 'You get (₹)', status: 'Status', reference: 'Bank reference',
  notFinal: 'This month is not finished. More income can still be added.', computer: 'This paper was made by a computer and needs no signature.',
  kinds: { sponsor: 'Sponsor income', pair: 'Pair income', repurchase: 'Repurchase commission', nano_bonus: 'Nano card bonus', level_bonus: 'Level bonus', performance_bonus: 'Performance bonus' } as Record<string, string>,
  states: { held: 'Held until your KYC is approved', blocked: 'Held. Please contact support', ready: 'Approved', sent: 'Sent to the bank', paid: 'Paid', failed: 'The bank could not pay', moved: 'Added to a later payout' } as Record<string, string>,
  receipt: 'Payout receipt', number: 'Receipt number', date: 'Date', forDays: 'For', reason: 'Details', earnedAll: 'Earned', heldBefore: 'Held before, paid now', tdsCut: 'TDS', cardCut: 'Nano card', chargeCut: 'Admin charge', bank: 'Bank account', paidOn: 'Paid on', ending: (bank: string, last: string) => `${bank}, ending in ${last}`,
  letter: 'Welcome letter', dear: (n: string) => `Dear ${n},`, regards: 'With best wishes,',
  sign: 'Authorised signature',
  text: (c: string, id: string, n: string, d: string) => [`Welcome to ${c}. We are happy that you joined us.`, `This letter confirms that ${n} joined ${c} as a member on ${d}. You can use it as proof of your membership.`, `Your member ID is ${id}. Use it with your password to log in. Never share your password with anyone.`, 'To get your earnings in your bank account, please send your PAN, Aadhaar and bank details once.', 'If you need help, please contact our support.'],
};
type Words = typeof EN;
const HI: Words = {
  memberId: 'सदस्य आईडी', name: 'नाम', pan: 'पैन', joined: 'जुड़ने की तारीख़', sponsor: 'किसने जोड़ा',
  statement: 'विवरण:', income: 'कमाई', period: 'हफ़्ता या महीना', kind: 'कमाई', count: 'संख्या', amount: 'राशि (₹)', total: 'कुल', nothing: 'इस महीने कोई स्वीकृत कमाई नहीं है।',
  payouts: 'भुगतान', earned: 'कमाई (₹)', before: 'पहले से रुकी राशि (₹)', tds: 'टीडीएस (₹)', card: 'नैनो कार्ड (₹)', charge: 'प्रशासन शुल्क (₹)', net: 'आपको मिलेंगे (₹)', status: 'स्थिति', reference: 'बैंक संदर्भ',
  notFinal: 'यह महीना अभी पूरा नहीं हुआ है। और कमाई जुड़ सकती है।', computer: 'यह विवरण कंप्यूटर से बना है और इस पर हस्ताक्षर की ज़रूरत नहीं है।',
  kinds: { sponsor: 'स्पॉन्सर कमाई', pair: 'जोड़ी कमाई', repurchase: 'दोबारा ख़रीद कमीशन', nano_bonus: 'नैनो कार्ड बोनस', level_bonus: 'लेवल बोनस', performance_bonus: 'परफ़ॉर्मेंस बोनस' },
  states: { held: 'आपका KYC स्वीकृत होने तक रुका है', blocked: 'रुका है। कृपया सहायता से संपर्क करें', ready: 'स्वीकृत', sent: 'बैंक को भेजा गया', paid: 'भुगतान हो गया', failed: 'बैंक भुगतान नहीं कर सका', moved: 'बाद के भुगतान में जोड़ा गया' },
  receipt: 'भुगतान रसीद', number: 'रसीद नंबर', date: 'तारीख़', forDays: 'अवधि', reason: 'विवरण', earnedAll: 'कमाई', heldBefore: 'पहले से रुकी राशि, अब शामिल', tdsCut: 'टीडीएस', cardCut: 'नैनो कार्ड', chargeCut: 'प्रशासन शुल्क', bank: 'बैंक खाता', paidOn: 'भुगतान की तारीख़', ending: (bank, last) => `${bank}, अंतिम अंक ${last}`,
  letter: 'स्वागत पत्र', dear: n => `प्रिय ${n},`, regards: 'शुभकामनाओं के साथ,',
  sign: 'अधिकृत हस्ताक्षर',
  text: (c, id, n, d) => [`${c} में आपका स्वागत है। हमें ख़ुशी है कि आप हमसे जुड़े।`, `यह पत्र प्रमाणित करता है कि ${n} ${d} को ${c} के सदस्य बने। आप इसे अपनी सदस्यता के प्रमाण के रूप में इस्तेमाल कर सकते हैं।`, `आपकी सदस्य आईडी ${id} है। लॉग इन करने के लिए इसे अपने पासवर्ड के साथ इस्तेमाल करें। अपना पासवर्ड किसी को न बताएँ।`, 'अपनी कमाई बैंक खाते में पाने के लिए कृपया एक बार अपना पैन, आधार और बैंक विवरण भेजें।', 'मदद के लिए कृपया हमारी सहायता टीम से संपर्क करें।'],
};
const GU: Words = {
  memberId: 'સભ્ય આઈડી', name: 'નામ', pan: 'પાન', joined: 'જોડાયાની તારીખ', sponsor: 'કોણે જોડ્યા',
  statement: 'વિગત:', income: 'કમાણી', period: 'અઠવાડિયું અથવા મહિનો', kind: 'કમાણી', count: 'સંખ્યા', amount: 'રકમ (₹)', total: 'કુલ', nothing: 'આ મહિને કોઈ મંજૂર કમાણી નથી.',
  payouts: 'ચુકવણી', earned: 'કમાણી (₹)', before: 'પહેલાં રોકાયેલી રકમ (₹)', tds: 'ટીડીએસ (₹)', card: 'નેનો કાર્ડ (₹)', charge: 'વહીવટી ચાર્જ (₹)', net: 'તમને મળશે (₹)', status: 'સ્થિતિ', reference: 'બેંક સંદર્ભ',
  notFinal: 'આ મહિનો હજી પૂરો થયો નથી. વધુ કમાણી ઉમેરાઈ શકે છે.', computer: 'આ વિગત કમ્પ્યુટરથી બની છે અને તેના પર સહીની જરૂર નથી.',
  kinds: { sponsor: 'સ્પોન્સર કમાણી', pair: 'જોડી કમાણી', repurchase: 'ફરી ખરીદી કમિશન', nano_bonus: 'નેનો કાર્ડ બોનસ', level_bonus: 'લેવલ બોનસ', performance_bonus: 'પરફોર્મન્સ બોનસ' },
  states: { held: 'તમારું KYC મંજૂર થાય ત્યાં સુધી રોકાયેલ છે', blocked: 'રોકાયેલ છે. કૃપા કરીને સહાયનો સંપર્ક કરો', ready: 'મંજૂર', sent: 'બેંકને મોકલ્યું', paid: 'ચૂકવાઈ ગયું', failed: 'બેંક ચૂકવી શકી નહીં', moved: 'પછીની ચુકવણીમાં ઉમેરાયું' },
  receipt: 'ચુકવણી રસીદ', number: 'રસીદ નંબર', date: 'તારીખ', forDays: 'સમયગાળો', reason: 'વિગત', earnedAll: 'કમાણી', heldBefore: 'પહેલાં રોકાયેલી રકમ, હવે ઉમેરી', tdsCut: 'ટીડીએસ', cardCut: 'નેનો કાર્ડ', chargeCut: 'વહીવટી ચાર્જ', bank: 'બેંક ખાતું', paidOn: 'ચુકવણીની તારીખ', ending: (bank, last) => `${bank}, છેલ્લા અંક ${last}`,
  letter: 'સ્વાગત પત્ર', dear: n => `પ્રિય ${n},`, regards: 'શુભેચ્છાઓ સાથે,',
  sign: 'અધિકૃત સહી',
  text: (c, id, n, d) => [`${c}માં તમારું સ્વાગત છે. તમે અમારી સાથે જોડાયા તેનો અમને આનંદ છે.`, `આ પત્ર પ્રમાણિત કરે છે કે ${n} ${d}ના રોજ ${c}ના સભ્ય બન્યા. તમે તેને તમારા સભ્યપદના પુરાવા તરીકે વાપરી શકો છો.`, `તમારું સભ્ય આઈડી ${id} છે. લોગ ઇન કરવા માટે તેનો તમારા પાસવર્ડ સાથે ઉપયોગ કરો. તમારો પાસવર્ડ કોઈને ન આપો.`, 'તમારી કમાણી બેંક ખાતામાં મેળવવા માટે કૃપા કરીને એક વાર તમારું પાન, આધાર અને બેંકની વિગતો મોકલો.', 'મદદ માટે કૃપા કરીને અમારી સહાય ટીમનો સંપર્ક કરો.'],
};

type Me = { code: string; name: string; type: string; pan: string; joinedAt: Date; sponsor: string | null };
/** The number on a payout receipt. It never changes, and support can find the payout with it. */
export const receiptNo = (payoutId: number) => `PAY-${String(payoutId).padStart(7, '0')}`;
/** "welcome-letter", a month like "2027-01" for the monthly statement, or "receipt-" and the number of a payout. */
export async function paperPage(memberId: number, paper: string, language: string): Promise<string> {
  const isLetter = paper === 'welcome-letter', payoutId = Number(/^receipt-([1-9]\d{0,14})$/.exec(paper)?.[1] ?? 0);
  if (!isLetter && !payoutId && !/^20\d\d-(0[1-9]|1[0-2])$/.test(paper)) throw notFound('This paper');
  const w = language === 'hi' ? HI : language === 'gu' ? GU : EN, day = (d: string | Date) => new Date(d).toLocaleDateString(`${language}-IN-u-nu-latn`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const [me, { seller }] = await Promise.all([one<Me>(pool, `SELECT m.member_code AS code, m.full_name AS name, m.type, 'XXXXXX' || m.pan_last4 AS pan, coalesce(m.orange_at, m.green_at, m.joined_at) AS "joinedAt", s.full_name || ' (' || s.member_code || ')' AS sponsor
    FROM members m LEFT JOIN members s ON s.id = m.sponsor_id WHERE m.id = $1`, [memberId]), savedSettings(pool)]);
  const m = me!, line = (label: string, value: string | null) => value ? `${label}: <b>${safe(value)}</b><br>` : '';
  const who = `<div class="two"><div><b>${safe(seller?.name)}</b><br>${safe(seller?.address)}</div><div>${line(w.name, m.name)}${line(w.memberId, m.code)}${isLetter ? line(w.joined, day(m.joinedAt)) + line(w.sponsor, m.sponsor) : line(w.pan, m.pan)}</div></div>`;
  if (isLetter) {
    if (m.type === 'red') throw new ApiError(409, 'PAY_FIRST', 'You get the welcome letter after your first purchase.');
    if (!seller) throw new ApiError(409, 'NOT_READY', 'The welcome letter is not ready yet. Please try again later.');
    return printPage(w.letter, `<h1>${w.letter}</h1>${who}<p>${safe(w.dear(m.name))}</p>${w.text(seller.name, m.code, m.name, day(m.joinedAt)).map(t => `<p>${safe(t)}</p>`).join('')}<p>${w.regards}<br><b>${safe(seller.name)}</b></p><p><br><br>${w.sign}</p>`, language);
  }
  if (payoutId) return receipt(memberId, payoutId, w, language, day, who);
  const now = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
  if (paper > now) throw notFound('This statement');
  type Paid = { from: string; to: string; earned: number; before: number; tds: number; charge: number; card: number; net: number; status: string; hold: string | null; reference: string | null };
  const [income, paid] = await Promise.all([monthEarnings(memberId, paper), rows<Paid>(pool, `SELECT d.starts_on AS "from", d.ends_on AS "to", p.earned_paise AS earned, p.held_before_paise AS before, p.tds_paise AS tds, p.admin_charge_paise AS charge, p.nano_fee_paise AS card, p.net_paise AS net, p.status, p.hold_reason AS hold, p.bank_reference AS reference
    FROM periods d JOIN payout_runs r ON r.period_id = d.id AND r.status IN ('approved', 'completed') JOIN payouts p ON p.run_id = r.id AND p.member_id = $1 WHERE d.ends_on >= $2::date AND d.ends_on < $2::date + interval '1 month' ORDER BY d.ends_on, d.kind DESC`, [memberId, `${paper}-01`])]);
  const dates = (x: { from: string; to: string }) => `${safe(day(x.from))} – ${safe(day(x.to))}`, heads = (...h: string[]) => `<thead><tr>${h.map(t => `<th>${t}</th>`).join('')}</tr></thead>`;
  const hasCharge = paid.some(p => p.charge > 0);                                           // the column is only there when something was taken
  const title = `${w.statement} ${new Date(`${paper}-01`).toLocaleDateString(`${language}-IN-u-nu-latn`, { month: 'long', year: 'numeric', timeZone: 'UTC' })}`;
  return printPage(`${title} ${m.code}`, `<h1>${safe(title)}</h1>${who}${paper === now || income.beingChecked.length ? `<p>${w.notFinal}</p>` : ''}
${income.list.length ? `<h2>${w.income}</h2><div class="wide"><table>${heads(w.period, w.kind, w.count, w.amount)}<tbody>
${[...income.list].reverse().map(x => `<tr><td>${dates(x)}</td><td>${w.kinds[x.kind]}</td><td class="n">${x.count}</td>${money(x.amountPaise)}</tr>`).join('\n')}
</tbody><tfoot><tr><th colspan="3">${w.total}</th>${money(income.totalPaise)}</tr></tfoot></table></div>` : `<p>${w.nothing}</p>`}
${paid.length ? `<h2>${w.payouts}</h2><div class="wide"><table>${heads(w.period, w.earned, w.before, w.tds, ...(hasCharge ? [w.charge] : []), w.card, w.net, w.status, w.reference)}<tbody>
${paid.map(p => `<tr><td>${dates(p)}</td>${money(p.earned)}${money(p.before)}${money(p.tds)}${hasCharge ? money(p.charge) : ''}${money(p.card)}${money(p.net)}<td>${w.states[p.status === 'held' && p.hold === 'blocked' ? 'blocked' : p.status]}</td><td>${p.status === 'paid' ? safe(p.reference) : ''}</td></tr>`).join('\n')}
</tbody></table></div>` : ''}<p>${w.computer}</p>`, language);
}

type Receipt = { from: string; to: string; approvedAt: Date; earned: number; before: number; tds: number; charge: number; card: number; net: number; status: string; hold: string | null; reference: string | null; paidAt: Date | null; bank: string | null; last4: string | null };
/** One payout with every income in it and its reason, everything that was taken off, and what went to the bank. */
async function receipt(memberId: number, payoutId: number, w: Words, language: string, day: (d: string | Date) => string, who: string): Promise<string> {
  const p = await one<Receipt>(pool, `SELECT d.starts_on AS "from", d.ends_on AS "to", r.approved_at AS "approvedAt", p.earned_paise AS earned, p.held_before_paise AS before, p.tds_paise AS tds, p.admin_charge_paise AS charge, p.nano_fee_paise AS card, p.net_paise AS net, p.status, p.hold_reason AS hold,
      p.bank_reference AS reference, p.paid_at AS "paidAt", k.bank_name AS bank, k.bank_account_last4 AS last4
    FROM payouts p JOIN payout_runs r ON r.id = p.run_id AND r.status IN ('approved', 'completed') JOIN periods d ON d.id = r.period_id LEFT JOIN kyc_requests k ON k.id = p.kyc_id WHERE p.id = $1 AND p.member_id = $2`, [payoutId, memberId]);
  if (!p) throw notFound('This receipt');
  const lines = await payoutLines(memberId, payoutId, language), fact = (label: string, value: string | null) => value ? `${label}: <b>${safe(value)}</b><br>` : '', isPaid = p.status === 'paid';
  const sum = (label: string, paise: number, sign = '') => `<tr><th colspan="2">${label}</th><td class="n">${sign}${rupees(paise)}</td></tr>`;
  return printPage(`${w.receipt} ${receiptNo(payoutId)}`, `<h1>${w.receipt}</h1>${who}<p>${fact(w.number, receiptNo(payoutId))}${fact(w.date, day(p.paidAt ?? p.approvedAt))}${fact(w.forDays, `${day(p.from)} – ${day(p.to)}`)}${fact(w.status, w.states[p.status === 'held' && p.hold === 'blocked' ? 'blocked' : p.status]!)}</p>
<div class="wide"><table><thead><tr><th>${w.kind}</th><th>${w.reason}</th><th>${w.amount}</th></tr></thead><tbody>
${lines.map(l => `<tr><td>${w.kinds[l.kind]}</td><td>${safe(l.words)}</td>${money(l.paise)}</tr>`).join('\n')}
</tbody><tfoot>${sum(w.earnedAll, p.earned)}${p.before ? sum(w.heldBefore, p.before, '+ ') : ''}${p.tds ? sum(w.tdsCut, p.tds, '− ') : ''}${p.charge ? sum(w.chargeCut, p.charge, '− ') : ''}${p.card ? sum(w.cardCut, p.card, '− ') : ''}${sum(w.net, p.net)}</tfoot></table></div>
<p>${fact(w.bank, p.bank && p.last4 ? w.ending(p.bank, p.last4) : null)}${isPaid ? fact(w.paidOn, day(p.paidAt!)) + fact(w.reference, p.reference) : ''}</p><p>${w.computer}</p>`, language);
}
