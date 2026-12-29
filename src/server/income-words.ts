// The reason of every income in simple words, in the member's own language. The same words are used on the page,
// in the statement and in messages. The Hindi and Gujarati must be read once by someone who speaks them.

type Language = 'en' | 'hi' | 'gu';
const pick = (language: string): Language => language === 'hi' || language === 'gu' ? language : 'en';
const day = (l: Language, date: string | Date) => new Date(date).toLocaleDateString(`${l}-IN-u-nu-latn`, { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
const month = (l: Language, date: string) => new Date(date).toLocaleDateString(`${l}-IN-u-nu-latn`, { month: 'long', timeZone: 'UTC' });
/** ₹8,990 or ₹12.50 */
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;
const percent = (bp: number) => `${bp / 100}%`;
type Side = 'left' | 'right';
const SIDE: Record<Language, Record<Side, string>> = { en: { left: 'left', right: 'right' }, hi: { left: 'बाईं', right: 'दाईं' }, gu: { left: 'ડાબી', right: 'જમણી' } };

const WORDS = {
  en: {
    sponsor: (m: string, name: string, d: string) => `${m}, because ${name} became Green on ${d}.`,
    pairs: (m: string, n: number) => `${m} for ${n} ${n === 1 ? 'pair' : 'pairs'}.`,
    limit: (earned: string, limit: string, lost: string) => `You earned ${earned}. The weekly limit is ${limit}, so ${lost} is not paid.`,
    noPair: 'No new pair this week.',
    firstPair: 'Your first pair is ready. It is paid when one more person in your team becomes Green.',
    notGreen: 'These people are saved for you. Become Green in time to earn from them.',
    flushed: (n: number) => `${n} ${n === 1 ? 'pair was' : 'pairs were'} lost, because you were not Green by your last day.`,
    greenNow: 'Your last day is over. New pairs are lost every week until you become Green.',
    peopleSaved: (n: number, side: string) => `${n} ${n === 1 ? 'person' : 'people'} on your ${side} ${n === 1 ? 'is' : 'are'} saved for next week.`,
    commission: (m: string, p: string, of: string) => `${m}, which is ${p} of ${of}.`,
    missed: (m: string, mon: string) => `${m} was not paid, because the ${mon} purchase was not made.`,
    oneSide: 'No commission this month, because only one side of your team bought products.',
    moneySaved: (m: string, side: string) => `${m} on your ${side} is saved for next month.`,
    nano: (m: string, l: number, r: number) => `${m}, because you have ${l} nano card members on your left and ${r} on your right.`,
    level: (m: string, name: string) => `${m}, because you reached the level ${name}.`,
    waiting: (m: string, n: number) => `${m} is waiting for you. Become Green in ${n} ${n === 1 ? 'day' : 'days'} to get it.`,
  },
  hi: {
    sponsor: (m: string, name: string, d: string) => `${m}, क्योंकि ${name} ${d} को ग्रीन बने।`,
    pairs: (m: string, n: number) => `${n} जोड़ी के लिए ${m}।`,
    limit: (earned: string, limit: string, lost: string) => `आपने ${earned} कमाए। हफ़्ते की सीमा ${limit} है, इसलिए ${lost} नहीं मिलेंगे।`,
    noPair: 'इस हफ़्ते कोई नई जोड़ी नहीं बनी।',
    firstPair: 'आपकी पहली जोड़ी तैयार है। आपकी टीम में एक और व्यक्ति के ग्रीन बनने पर पैसा मिलेगा।',
    notGreen: 'ये लोग आपके लिए सुरक्षित हैं। इनसे कमाने के लिए समय पर ग्रीन बनें।',
    flushed: (n: number) => `${n} जोड़ी का पैसा नहीं मिला, क्योंकि आप आख़िरी तारीख़ तक ग्रीन नहीं बने।`,
    greenNow: 'आपकी आख़िरी तारीख़ निकल चुकी है। जब तक आप ग्रीन नहीं बनते, हर हफ़्ते नई जोड़ियों का पैसा नहीं मिलेगा।',
    peopleSaved: (n: number, side: string) => `आपकी ${side} तरफ़ के ${n} लोग अगले हफ़्ते के लिए सुरक्षित हैं।`,
    commission: (m: string, p: string, of: string) => `${m}, यानी ${of} का ${p}।`,
    missed: (m: string, mon: string) => `${m} नहीं मिले, क्योंकि ${mon} की ख़रीदारी नहीं हुई।`,
    oneSide: 'इस महीने कमीशन नहीं है, क्योंकि टीम की सिर्फ़ एक तरफ़ से ख़रीदारी हुई।',
    moneySaved: (m: string, side: string) => `आपकी ${side} तरफ़ के ${m} अगले महीने के लिए सुरक्षित हैं।`,
    nano: (m: string, l: number, r: number) => `${m}, क्योंकि आपकी बाईं तरफ़ ${l} और दाईं तरफ़ ${r} नैनो कार्ड सदस्य हैं।`,
    level: (m: string, name: string) => `${m}, क्योंकि आप ${name} लेवल पर पहुँचे।`,
    waiting: (m: string, n: number) => `${m} आपका इंतज़ार कर रहे हैं। इन्हें पाने के लिए ${n} दिन में ग्रीन बनें।`,
  },
  gu: {
    sponsor: (m: string, name: string, d: string) => `${m}, કારણ કે ${name} ${d}ના રોજ ગ્રીન બન્યા.`,
    pairs: (m: string, n: number) => `${n} જોડી માટે ${m}.`,
    limit: (earned: string, limit: string, lost: string) => `તમે ${earned} કમાયા. અઠવાડિયાની મર્યાદા ${limit} છે, તેથી ${lost} નહીં મળે.`,
    noPair: 'આ અઠવાડિયે કોઈ નવી જોડી બની નથી.',
    firstPair: 'તમારી પહેલી જોડી તૈયાર છે. તમારી ટીમમાં એક વધુ વ્યક્તિ ગ્રીન બને ત્યારે પૈસા મળશે.',
    notGreen: 'આ લોકો તમારા માટે સાચવેલા છે. તેમનાથી કમાવા માટે સમયસર ગ્રીન બનો.',
    flushed: (n: number) => `${n} જોડીના પૈસા મળ્યા નથી, કારણ કે તમે છેલ્લી તારીખ સુધીમાં ગ્રીન બન્યા નહીં.`,
    greenNow: 'તમારી છેલ્લી તારીખ પૂરી થઈ ગઈ છે. તમે ગ્રીન ન બનો ત્યાં સુધી દર અઠવાડિયે નવી જોડીના પૈસા નહીં મળે.',
    peopleSaved: (n: number, side: string) => `તમારી ${side} બાજુના ${n} લોકો આવતા અઠવાડિયા માટે સાચવેલા છે.`,
    commission: (m: string, p: string, of: string) => `${m}, એટલે કે ${of}ના ${p}.`,
    missed: (m: string, mon: string) => `${m} મળ્યા નથી, કારણ કે ${mon}ની ખરીદી થઈ નથી.`,
    oneSide: 'આ મહિને કમિશન નથી, કારણ કે ટીમની ફક્ત એક બાજુએ ખરીદી કરી.',
    moneySaved: (m: string, side: string) => `તમારી ${side} બાજુના ${m} આવતા મહિના માટે સાચવેલા છે.`,
    nano: (m: string, l: number, r: number) => `${m}, કારણ કે તમારી ડાબી બાજુ ${l} અને જમણી બાજુ ${r} નેનો કાર્ડ સભ્યો છે.`,
    level: (m: string, name: string) => `${m}, કારણ કે તમે ${name} લેવલ પર પહોંચ્યા.`,
    waiting: (m: string, n: number) => `${m} તમારી રાહ જુએ છે. તે મેળવવા ${n} દિવસમાં ગ્રીન બનો.`,
  },
};

/** Both sides of the match, as people or as money: Left 510, right 500. */
export const matchWords = (language: string, left: number, right: number, isMoney = false): string => {
  const l = pick(language), n = (x: number) => isMoney ? rupees(x) : x.toLocaleString('en-IN');
  return l === 'hi' ? `बाईं तरफ़ ${n(left)}, दाईं तरफ़ ${n(right)}।` : l === 'gu' ? `ડાબી બાજુ ${n(left)}, જમણી બાજુ ${n(right)}.` : `Left ${n(left)}, right ${n(right)}.`;
};
export type Week = { pairs: number; earnedPaise: number; limitPaise: number; paidPaise: number; lostPaise: number; flushedPairs: number; leftSaved: number; rightSaved: number; tailCompleted: boolean; wasGreen: boolean; limitOver: boolean };
export function pairWords(language: string, w: Week): string {
  const l = pick(language), t = WORDS[l], saved = (['left', 'right'] as const).map(s => ({ s, n: s === 'left' ? w.leftSaved : w.rightSaved })).filter(x => x.n > 0);
  return [
    w.lostPaise > 0 ? t.limit(rupees(w.earnedPaise), rupees(w.limitPaise), rupees(w.lostPaise)) : w.pairs > 0 ? t.pairs(rupees(w.paidPaise), w.pairs) : !w.flushedPairs && t.noPair,
    w.flushedPairs > 0 && t.flushed(w.flushedPairs),
    ...(!w.wasGreen && w.limitOver ? [t.greenNow] : !w.wasGreen && saved.length ? [t.notGreen] : !w.tailCompleted && saved.length === 2 ? [t.firstPair] : saved.map(x => t.peopleSaved(x.n, SIDE[l][x.s]))),
  ].filter(Boolean).join(' ');
}

export type Month = { from: string; matchedPaise: number; commissionBp: number; paidPaise: number; missedPaise: number; leftSavedPaise: number; rightSavedPaise: number };
export function repurchaseWords(language: string, m: Month): string {
  const l = pick(language), t = WORDS[l];
  return [
    m.missedPaise > 0 ? t.missed(rupees(m.missedPaise), month(l, m.from)) : m.paidPaise > 0 ? t.commission(rupees(m.paidPaise), percent(m.commissionBp), rupees(m.matchedPaise)) : t.oneSide,
    m.leftSavedPaise > 0 && t.moneySaved(rupees(m.leftSavedPaise), SIDE[l].left), m.rightSavedPaise > 0 && t.moneySaved(rupees(m.rightSavedPaise), SIDE[l].right),
  ].filter(Boolean).join(' ');
}

export const sponsorWords = (language: string, paise: number, name: string, greenAt: Date) => { const l = pick(language); return WORDS[l].sponsor(rupees(paise), name, day(l, greenAt)); };
export const bonusWords = (language: string, paise: number, r: { left?: number; right?: number; level?: string }) => { const t = WORDS[pick(language)]; return r.level ? t.level(rupees(paise), r.level) : t.nano(rupees(paise), r.left ?? 0, r.right ?? 0); };
export const waitingWords = (language: string, paise: number, days: number) => WORDS[pick(language)].waiting(rupees(paise), days);

// The same way of writing amounts and dates in messages.
export const rupeeWords = rupees, dayWords = (language: string, date: string) => day(pick(language), date), monthWords = (language: string, date: string) => month(pick(language), date);
