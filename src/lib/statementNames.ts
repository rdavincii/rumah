// Who, what for and which category: from the bank's wording of one line, on the device.
// Used for every line first; the AI then writes the names more nicely (statementRead.ts), and where it
// cannot (no signal, busy) this answer stays. Tested in tests/statementNames.test.ts.
import { normaliseStore, tidyStore } from './receiptLines';
import type { Way } from './statementText';
import { titleCaseWords } from './titleCase';

export interface Named {
  /** The shop, company or person. '' when the line names nobody. */
  who: string;
  /** What it was for, in a few words. '' when unclear. */
  what: string;
  category: string;
  /** How it was paid, in the app's own words ("DuitNow QR"). '' when unclear. */
  method: string;
  /** Between the holder's own accounts, or paying off a card: not spending and not income. */
  own: boolean;
}

/** The bank's words for the kind of transaction, in front of the name. */
const KIND =
  /^(?:success(?:ful)?|completed|berjaya|sales? (?:debit|dr)|pos(?: (?:debit|purchase))?|(?:retail |card )?purchase|(?:payment via )?my ?debit(?: purchase)?|(?:debit|visa|mastercard|contactless)(?: (?:card|debit))?(?: purchase)?|(?:mae )?qr(?: ?pay(?:ment)?| purchase)?|duitnow[ _]?(?:qr)?(?:tngd)?(?: (?:transfer|trsf|trf|payment|pay|to account|from account|to|from))?|scan ?& ?pay|p2[pm]|fund transfer|transfer|trsf|trf|instant (?:transfer|trf)|ibft|ibg|interbank giro|giro|dep-ecp|fpx|online (?:transfer|payment|banking)|bill payment|jompay|pymt|payment|cash withdrawal|atm(?: withdrawal| cash)?|misc(?:ellaneous)?|advice|m2u|recurring|auto ?(?:debit|pay)|direct debit|esi|salary|gaji|dr|cr|debit|credit|to|from|fr|via|a\/c?|acc(?:ount)?|quick)(?![a-z0-9])[\s\-:*/.]*/i;

/** Lines that name nothing. */
const NOISE = /^(?:mbb ct|cimb ct|ct|qr ?pay|qr|ref(?:erence)?|n\/?a|nil|na|none|transfer|fund transfer|payment|pymt|bayaran|duitnow(?: transfer)?|pos|my|mys|malaysia)?[\W\d]*$/i;

const PERSON = /(?:^|\s)(?:bin|binti|bt|bte|bn|a\/l|a\/p|s\/o|d\/o|anak)(?:\s|$)/i;
const COMPANY = /\b(?:sdn|bhd|berhad|enterprise|ent|trading|store|shop|mart|restoran|restaurant|cafe|kedai|resources|services|holdings|malaysia|plt|global|solutions|bakery|kitchen|clinic|klinik|pharmacy|farmasi|hotel|station)\b/i;
const PLACE_END = /[\s,]+(?:kuala lumpur|petaling jaya|shah alam|subang jaya|johor bahru|pulau pinang|kota kinabalu|selangor|penang|cyberjaya|putrajaya|klang|ipoh|melaka|seremban|kuching|malaysia|mys|my|kul|kl)$/i;

/** First match wins: [words, what, category]. */
const SHOPS: [RegExp, string, string][] = [
  [/reload|top ?-?up/i, 'Reload', 'Other'],
  [/\batm\b|cash withdrawal|pengeluaran tunai/i, 'Cash withdrawal', 'Other'],
  [/grab ?food|foodpanda|shopee ?food/i, 'Food delivery', 'Food & Drinks'],
  [/parking|parkir|\bmeter\b/i, 'Parking', 'Transport'],
  [/petronas|\bpetron\b|\bshell\b|caltex|\bbhp\b|\bsetel\b/i, 'Petrol', 'Transport'],
  [/\bplus (?:malaysia|expressway|highway)|\btoll?\b|litrak|\bduke\b|akleh|\brfid\b|smart ?tag/i, 'Toll', 'Transport'],
  [/rapid ?(?:kl|rail|bus)|\b(?:mrt|lrt|ktmb?|erl)\b|prasarana|komuter/i, 'Train or bus', 'Transport'],
  [/\bgrab\b|indrive|\bmaxim\b|\bbolt\b|airasia ride/i, 'Ride', 'Transport'],
  [/\bzus\b|starbucks|tealive|coffee|\bkopi\b|\bcafe\b|kafe|chagee|mixue|koppiku|richiamo|\btea\b|juice/i, 'Drinks', 'Food & Drinks'],
  [/lotus|mydin|jaya grocer|\baeon big|99 ?speed|speed ?mart|econsave|village grocer|\bgiant\b|hero market|\bnsk\b|pasar|runcit|super ?mart|supermarket|grocer|mini ?market/i, 'Groceries', 'Groceries'],
  [/7-?eleven|family ?mart|my ?news|\bcu mart|emart24/i, 'Convenience store', 'Groceries'],
  [/\bmcd|mcdonald|\bkfc\b|burger|pizza|subway|nando|marrybrown|texas chicken|domino|restoran|restaurant|\bnasi\b|mamak|makan|kitchen|bistro|warung|ayam|\bmee\b|satay|sushi|ramen|food|baker|\broti\b|dapur|cendol|a&w|\bdinner\b|\blunch\b|breakfast|sarapan|\bcake\b|\bkek\b/i, 'Meal', 'Food & Drinks'],
  [/netflix|spotify|youtube|disney|apple\.com|itunes|icloud|google|openai|chatgpt|anthropic|claude|canva|adobe|microsoft|\bviu\b/i, 'Subscription', 'Subscriptions'],
  [/tenaga nasional|\btnb\b|sesb|\bseb\b/i, 'Electricity', 'Bills & Utilities'],
  [/air selangor|syabas|ranhill|\bsaj\b|\bpbapp?\b|air melaka/i, 'Water bill', 'Bills & Utilities'],
  [/indah water|\biwk\b/i, 'Sewerage', 'Bills & Utilities'],
  [/unifi|telekom|time ?dotcom|astro|\btm net/i, 'Internet', 'Bills & Utilities'],
  [/maxis|hotlink|celcom|\bdigi\b|u ?mobile|yes ?5g|redone|\bxox\b|tune ?talk/i, 'Phone bill', 'Bills & Utilities'],
  [/coway|cuckoo/i, 'Water filter', 'Bills & Utilities'],
  [/takaful|insurans|insurance|prudential|\baia\b|great eastern|allianz|zurich|etiqa/i, 'Insurance', 'Bills & Utilities'],
  [/pharmacy|farmasi|alpro|\bcaring\b|clinic|klinik|hospital|dental|pergigian|medical/i, 'Health', 'Healthcare'],
  [/watson|guardian|sephora|salon|barber|gunting|\bspa\b|cosmetic|kosmetik/i, 'Personal care', 'Personal Care'],
  [/shopee|lazada|tiktok|shein|temu|zalora|taobao|amazon/i, 'Online shopping', 'Shopping'],
  [/uniqlo|\bh&m\b|\bikea\b|\bmr\.? ?d\.?i\.?y|eco-?shop|daiso|decathlon|parkson|padini|cotton on|senheng|courts|\baeon\b/i, 'Shopping', 'Shopping'],
  [/\bgsc\b|\btgv\b|cinema|wayang|steam ?games|playstation|nintendo|karaoke/i, 'Entertainment', 'Entertainment'],
  [/airasia|malaysia airlines|batik air|agoda|booking\.com|airbnb|traveloka|hotel|klook|trip\.com/i, 'Travel', 'Travel'],
  [/ptptn|udemy|coursera|universit|kolej|college|school|sekolah|tadika|tuition|tuisyen/i, 'Education', 'Education'],
  [/\bsewa\b|\brent(?:al)?\b|maintenance fee|mortgage|housing loan|pinjaman perumahan/i, 'Rent', 'Housing'],
  [/zakat|sedekah|\bderma\b|masjid|donation|infaq|tabung/i, 'Donation', 'Other'],
  [/annual fee|card fee|service ch|handling ch|\bcaj\b|\bcharges?\b|\bchrg\b|\bstamp duty/i, 'Bank charge', 'Bills & Utilities'],
];

const COME_IN: [RegExp, string, string][] = [
  [/salary|\bgaji\b|payroll/i, 'Salary', 'Salary'],
  [/\bbonus\b/i, 'Bonus', 'Bonus'],
  [/refund|reversal|bayaran balik/i, 'Refund', 'Refund'],
  [/cash ?back|rebate/i, 'Cashback', 'Refund'],
  [/interest|dividen|\bprofit\b|hibah|faedah/i, 'Interest', 'Investment'],
];

const OWN = /own a(?:cc|\/c)|akaun sendiri|intra ?-?acc|credit card (?:payment|bill)|card (?:payment|bill)|bayaran kad|payment received|payment ?-? ?thank you|payment via (?:m2u|clicks)|to savings|tabung haji/i;

const WALLET: Record<string, string> = { "Touch 'n Go": 'TNG eWallet', Boost: 'Boost', GrabPay: 'GrabPay', ShopeePay: 'ShopeePay' };

/** How it was paid, from the bank's words. */
export function methodOf(printed: string, bank?: string, card = false): string {
  if (card) return 'Credit card';
  const wallet = WALLET[bank ?? ''];
  if (wallet) return wallet;
  if (/duitnow[ _]?qr|qr ?pay|\bqr\b/i.test(printed)) return 'DuitNow QR';
  if (/sales? (?:debit|dr)|my ?debit|\bpos\b|debit card|\bvisa\b|mastercard|purchase|withdrawal|\batm\b/i.test(printed)) return 'Debit card';
  if (/fpx|transfer|trsf|\btrf\b|\bibg\b|giro|dep-ecp|jompay|online|\bm2u\b|duitnow|salary|\bgaji\b/i.test(printed)) return 'Online banking';
  return '';
}

/** "ZUS COFFEE KEPONG 2231 KUALA LUMPUR MY *" -> "ZUS Coffee Kepong". A shop the household knows keeps its name. */
export function cleanName(raw: string, stores: readonly string[] = []): string {
  let s = raw.replace(/_/g, ' ').trim();
  const star = s.search(/\*/);
  if (star > 2) s = s.slice(0, star);
  s = s.replace(/^[\W\d]+(?=[a-z])/i, '').replace(/[*#]+/g, ' ').replace(/(?<=[a-z]{3})\.com(?:\.my)?(?![a-z])/i, '');
  for (let i = 0; i < 4; i++) {
    const next = s.replace(/[\s,.\-/]+$/, '').replace(/(?<!\b(?:seksyen|section|sek|ss|usj|jalan|jln|lot|fasa|phase))\s[-#]?\d[\w-]*$/i, '');
    const short = next.replace(PLACE_END, '');
    const cut = /[a-z]{3}/i.test(short) ? short : next;
    if (cut === s) break;
    s = cut;
  }
  s = tidyStore(s, stores);
  if (stores.includes(s)) return s;
  s = s.replace(PLACE_END, (end) => (/[a-z]{3}/i.test(s.slice(0, -end.length)) ? '' : end));
  if (raw === raw.toUpperCase() || !/[A-Z]/.test(s)) s = titleCaseWords(s);
  return s.replace(/ (Bin|Binti|Bt|Bte|A\/L|A\/P|S\/O|D\/O)(?= )/g, (w) => w.toLowerCase());
}

/** The line without the words for the kind of transaction. */
function stripKind(line: string): string {
  let s = line.trim();
  for (let i = 0; i < 7; i++) {
    const next = s.replace(KIND, '');
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Is it the account holder? Banks cut long names off, so the start is enough. */
export function sameHolder(who: string, holder: string | undefined): boolean {
  const a = who.toLowerCase().replace(/[^a-z]/g, '');
  const b = (holder ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const n = Math.min(a.length, b.length);
  return n >= 10 && a.slice(0, n) === b.slice(0, n);
}

const isPerson = (who: string, printed: string) => PERSON.test(` ${who} `) || (!COMPANY.test(who) && /transfer|trsf|\btrf\b|\bibg\b|dep-ecp|ibft|duitnow(?![ _]?qr)/i.test(printed) && !SHOPS.some(([re]) => re.test(who)));

export function describe(lines: readonly string[], kind: Way, ctx: { bank?: string; card?: boolean; holder?: string; stores?: readonly string[] } = {}): Named {
  const printed = lines.join(' ');
  const method = methodOf(printed, ctx.bank, ctx.card);
  // An e-wallet prints the kind in front of the name: "Parking Flexi Parking MBSA".
  const plain = WALLET[ctx.bank ?? ''] ? lines.map((l) => stripKind(l).replace(/^(\w{4,}) (?=.*\b\1\b)/i, '')) : lines;
  const rest = plain.map((l, i) => (i === 0 || KIND.test(l) ? stripKind(l) : l).trim()).filter((l) => l && !NOISE.test(l));
  const own = OWN.test(printed) || (!!rest[0] && sameHolder(cleanName(rest[0]), ctx.holder));
  if (own) {
    const card = /card|kad\b|payment received|thank you/i.test(printed);
    return { who: rest[0] && !card ? cleanName(rest[0]) : (ctx.bank ?? ''), what: card ? 'Card payment' : 'Own transfer', category: kind === 'income' ? 'Transfer' : 'Other', method, own: true };
  }
  // Money put into an e-wallet comes from your own bank account.
  if (kind === 'income' && WALLET[ctx.bank ?? ''] && /reload|top ?-?up|cash ?in/i.test(printed)) return { who: '', what: 'Reload', category: 'Transfer', method, own: true };

  if (kind === 'income') {
    const hit = COME_IN.find(([re]) => re.test(printed));
    const who = rest[0] && !(hit && hit[0].test(rest[0]) && rest[0].split(/\s+/).length < 3) ? cleanName(rest[0].replace(/\s+(?:refund|reversal|cash ?back)$/i, ''), ctx.stores) : (ctx.bank ?? '');
    if (hit) return { who, what: hit[1], category: hit[2], method, own: false };
    return { who, what: noteOf(rest[1]) || 'Transfer', category: 'Transfer', method, own: false };
  }

  const who = rest[0] ? cleanName(rest[0], ctx.stores) : '';
  const hit = SHOPS.find(([re]) => re.test(rest.length ? rest.join(' ') : printed));
  if (isPerson(rest[0] ?? '', printed) && who) {
    const note = noteOf(rest[1]);
    const by = note ? SHOPS.find(([re]) => re.test(note)) : undefined;
    return { who, what: note || 'Transfer', category: by?.[2] ?? 'Other', method, own: false };
  }
  if (hit) return { who: /^(?:Bank charge|Cash withdrawal)$/.test(hit[1]) ? (ctx.bank ?? '') : who, what: hit[1], category: hit[2], method, own: false };
  return { who, what: '', category: 'Other', method, own: false };
}

/** The payer's own note on a transfer. */
function noteOf(line: string | undefined): string {
  if (!line || NOISE.test(line) || !/[a-z]{2}/i.test(line)) return '';
  const s = line.replace(/[*_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s === s.toUpperCase() || s === s.toLowerCase() ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s;
}

/** The same shop or person on the next statement: the wording without its kind, numbers and signs. */
export function bankKey(printed: string | undefined): string {
  const parts = (printed ?? '').split(' | ');
  const key = parts
    .map((l, i) => (i === 0 || KIND.test(l) ? stripKind(l) : l))
    .filter((l) => !NOISE.test(l))
    .join(' ')
    .toLowerCase()
    .replace(/\S*\d\S*/g, ' ')
    .replace(/[^a-z\u00c0-\uffff]+/g, '');
  return key.length >= 4 ? key : '';
}

/** Do two names mean the same shop or person? */
export function alike(a: string | undefined, b: string | undefined): boolean {
  const x = normaliseStore(a);
  const y = normaliseStore(b);
  if (x.length < 3 || y.length < 3) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const word = (s: string | undefined) => (s ?? '').toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length >= 4 && !/^(restoran|kedai|pasar|klinik|cafe|kafe|bank|encik|puan|muhammad|mohd|mohamad|nurul|ahmad|hotel)$/.test(w));
  return !!word(a) && word(a) === word(b);
}
