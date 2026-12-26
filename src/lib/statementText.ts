// Reads a bank statement from its own text (a PDF's words with their places, or a CSV), without AI:
// the dates, the amounts, which way the money went, and the bank's wording of each line. The running
// balance is used as a check, so an amount or a direction that does not add up is noticed.
// Pure (no browser, no network): tested in tests/statementText.test.ts.

export type Way = 'expense' | 'income';

export interface Word {
  x: number;
  x2: number;
  t: string;
}

/** One printed line, words from left to right. `y` grows down the page. */
export interface Line {
  page: number;
  y: number;
  h: number;
  words: Word[];
}

export interface BankRow {
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm, when printed. */
  time?: string;
  /** The bank's own words, line by line, without amounts and long numbers. */
  lines: string[];
  sen: number;
  kind: Way;
  balanceSen?: number;
  /** The direction is printed (a sign, a column) or proven by the balance; otherwise it is a guess from the words. */
  sure: boolean;
  /** The balance after this line does not fit its amount. */
  off?: boolean;
}

export interface BankText {
  rows: BankRow[];
  bank?: string;
  /** A credit card statement: amounts are spending unless marked CR. */
  card: boolean;
  /** Every line fits the running balance. Undefined when there is no balance to go by. */
  addsUp?: boolean;
  closingSen?: number;
  /** Lines with an amount that did not become a row (many: the layout was not understood). */
  missed?: number;
  /** The account holder as printed. Only used on the device, to spot transfers to oneself. */
  holder?: string;
}

// ------------------------------------------------------------ words and lines

export interface TextItem {
  str: string;
  x: number;
  /** Baseline, growing down the page. */
  y: number;
  w: number;
  h: number;
}

/** A page's text pieces as lines of words. */
export function toLines(items: readonly TextItem[], page: number): Line[] {
  const list = items.filter((i) => i.str.trim() && i.w >= 0).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: { y: number; h: number; items: TextItem[] }[] = [];
  for (const it of list) {
    const h = it.h || 8;
    const row = rows.findLast((r) => Math.abs(r.y - it.y) <= Math.max(1.5, Math.min(r.h, h) * 0.35));
    if (row) {
      row.items.push(it);
      row.h = Math.max(row.h, h);
    } else rows.push({ y: it.y, h, items: [it] });
  }
  return rows.map((r) => {
    const words: Word[] = [];
    let end = -Infinity;
    for (const it of r.items.sort((a, b) => a.x - b.x)) {
      const per = it.str.length ? it.w / it.str.length : 0;
      for (const m of it.str.matchAll(/\S+/g)) {
        const x = it.x + per * m.index;
        const x2 = x + per * m[0].length;
        const last = words.at(-1);
        // Some PDFs draw one word in pieces: glue what touches.
        if (last && m.index === 0 && x - end < r.h * 0.12 && x - end > -r.h) {
          last.t += m[0];
          last.x2 = x2;
        } else words.push({ x, x2, t: m[0] });
        end = x2;
      }
      if (/\s$/.test(it.str)) end = -Infinity;
    }
    return { page, y: r.y, h: r.h, words };
  });
}

// ------------------------------------------------------------ amounts

const MONEY = /^\(?[+\-−–]?(?:RM|MYR)?[+\-−–]?(?:\d{1,3}(?:,\d{3})+|\d+)?\.\d{2}\)?(?:[+\-−–]|CR|DR)?$/i;

export interface Money {
  sen: number;
  /** -1 money out, 1 money in, 0 not printed. */
  sign: -1 | 0 | 1;
}

/** "1,250.00", "130.45-", "RM20.00+", "(12.00)", "88.00CR". Null when it is not an amount with sen. */
export function readMoney(text: string): Money | null {
  const s = text.replace(/\s+/g, '');
  if (!MONEY.test(s)) return null;
  const sen = Math.round(Number(s.replace(/[^\d.]/g, '')) * 100);
  if (!Number.isSafeInteger(sen)) return null;
  const sign = /[-−–]|^\(|DR$/i.test(s) ? -1 : /\+|CR$/i.test(s) ? 1 : 0;
  return { sen, sign };
}

/** Puts "RM 12.00", "12.00 CR" and "- 12.00" back together, so an amount is always one word. */
function joinMoney(words: readonly Word[]): Word[] {
  const out: Word[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    const next = words[i + 1];
    if (next && next.x - w.x2 < 14 && /^[+\-−–]?(RM|MYR)?[+\-−–]?$/i.test(w.t) && readMoney(w.t + next.t)) {
      out.push({ x: w.x, x2: next.x2, t: w.t + next.t });
      i++;
      continue;
    }
    const last = out.at(-1);
    if (last && w.x - last.x2 < 14 && /^(CR|DR|[+\-−–])$/i.test(w.t) && readMoney(last.t)?.sign === 0) {
      last.t += w.t;
      last.x2 = w.x2;
      continue;
    }
    out.push({ ...w });
  }
  return out;
}

// ------------------------------------------------------------ dates

const MONTH: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12,
};

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m > 12 && d <= 12) [m, d] = [d, m];
  if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** The year of a "05/12" or "5 Dec": the latest one that is not after the statement itself. */
function yearFor(m: number, d: number, asOf: string): string | null {
  const y = Number(asOf.slice(0, 4));
  const now = iso(y, m, d);
  if (now && Date.parse(now) - Date.parse(asOf) > 7 * 86400000) return iso(y - 1, m, d);
  return now ?? iso(y - 1, m, d);
}

/** One date written any of the usual ways. A date without a year takes it from `asOf`. */
export function readDate(text: string, asOf: string): string | null {
  const s = text.trim().replace(/[,.]$/, '');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T.*)?$/.exec(s);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (m) return iso(+m[3]!, +m[2]!, +m[1]!);
  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) return yearFor(+m[2]!, +m[1]!, asOf);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[-/\s]?([a-z]{3,9})\.?(?:,?[-/\s]?(\d{4})|[-/](\d{2}))?$/i.exec(s);
  if (m) {
    const mo = MONTH[m[2]!.slice(0, 3).toLowerCase()];
    if (!mo) return null;
    const y = m[3] ?? m[4];
    return y ? iso(+y, mo, +m[1]!) : yearFor(mo, +m[1]!, asOf);
  }
  m = /^([a-z]{3,9})\.?\s(\d{1,2})(?:,?\s(\d{4}))?$/i.exec(s);
  if (m) {
    const mo = MONTH[m[1]!.slice(0, 3).toLowerCase()];
    if (!mo) return null;
    return m[3] ? iso(+m[3], mo, +m[2]!) : yearFor(mo, +m[2]!, asOf);
  }
  return null;
}

/** A date at word `i`, over up to three words ("5 Dec 2026"). */
function dateAt(words: readonly Word[], i: number, asOf: string): { iso: string; used: number } | null {
  for (const n of [3, 2, 1]) {
    if (i + n > words.length) continue;
    const at = readDate(words.slice(i, i + n).map((w) => w.t).join(' '), asOf);
    if (at) return { iso: at, used: n };
  }
  return null;
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(am|pm)?$/i;

function readTime(t: string, next?: string): string | null {
  const m = TIME.exec(t);
  if (!m) return null;
  let h = +m[1]!;
  const half = (m[3] ?? (/^(am|pm)$/i.test(next ?? '') ? next! : '')).toLowerCase();
  if (half === 'pm' && h < 12) h += 12;
  if (half === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/** The day the statement was made, for dates printed without a year. */
export function statementDay(text: string, today: string): string {
  const all = [...text.matchAll(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|\d{1,2}[\s-][A-Za-z]{3,9}[\s-]\d{4})\b/g)]
    .map((m) => ({ d: readDate(m[1]!, today), at: m.index }))
    .filter((x): x is { d: string; at: number } => !!x.d && x.d <= today);
  if (!all.length) return today;
  const named = /(statement|penyata)\s*(date)?|tarikh penyata|period|tempoh/gi;
  for (const m of text.matchAll(named)) {
    const near = all.filter((x) => x.at >= m.index && x.at - m.index < 90).map((x) => x.d);
    if (near.length) return near.sort().at(-1)!;
  }
  return all.map((x) => x.d).sort().at(-1)!;
}

// ------------------------------------------------------------ whose statement

const BANKS: [RegExp, string][] = [
  [/maybank|malayan banking|\bmae\b/i, 'Maybank'],
  [/cimb/i, 'CIMB'],
  [/public (islamic )?bank|\bpbe\b/i, 'Public Bank'],
  [/\brhb\b/i, 'RHB'],
  [/hong leong/i, 'Hong Leong Bank'],
  [/ambank|\bamonline\b/i, 'AmBank'],
  [/bank islam/i, 'Bank Islam'],
  [/bank rakyat|\birakyat\b/i, 'Bank Rakyat'],
  [/bank simpanan nasional|\bmybsn\b|\bbsn\b/i, 'BSN'],
  [/bank muamalat/i, 'Bank Muamalat'],
  [/gx ?bank/i, 'GXBank'],
  [/aeon bank/i, 'AEON Bank'],
  [/ryt bank/i, 'Ryt Bank'],
  [/boost bank/i, 'Boost Bank'],
  [/touch ?['’`]?n ?go|\btng\b/i, "Touch 'n Go"],
  [/alliance bank/i, 'Alliance Bank'],
  [/affin/i, 'Affin Bank'],
  [/agro ?bank/i, 'Agrobank'],
  [/mbsb/i, 'MBSB Bank'],
  [/standard chartered/i, 'Standard Chartered'],
  [/hsbc/i, 'HSBC'],
  [/ocbc/i, 'OCBC'],
  [/\buob\b|united overseas/i, 'UOB'],
  [/citibank/i, 'Citibank'],
  [/bigpay/i, 'BigPay'],
  [/shopeepay|spaylater/i, 'ShopeePay'],
  [/grabpay/i, 'GrabPay'],
  [/\bboost\b/i, 'Boost'],
  [/\bwise\b/i, 'Wise'],
];

/** The bank or wallet named first in a text. */
export function bankIn(text: string | undefined): string | undefined {
  let best: { at: number; name: string } | undefined;
  for (const [re, name] of BANKS) {
    const at = (text ?? '').search(re);
    if (at >= 0 && (!best || at < best.at)) best = { at, name };
  }
  return best?.name;
}

function holderIn(lines: readonly Line[]): string | undefined {
  for (const line of lines.slice(0, 40)) {
    // Only the first block of words: the page number or the account number may stand on the same line.
    const gap = line.words.findIndex((w, i) => i > 0 && w.x - line.words[i - 1]!.x2 > line.h * 1.6);
    const l = line.words.slice(0, gap < 0 ? undefined : gap).map((w) => w.t).join(' ');
    const t = l.replace(/^(name|nama|mr|mrs|ms|miss|encik|en|cik|puan|pn|tuan|dr)\b[.:\s/]*/i, '').trim();
    const titled = t !== l.trim();
    const m = /^([A-Z][A-Z'@.\-/ ]{5,60})(?:\s{2,}|\s*:|$)/.exec(t);
    if (m && (/\b(BIN|BINTI|BT|BTE|A\/L|A\/P)\b/.test(m[1]!) || titled) && m[1]!.trim().split(/\s+/).length >= 2) return m[1]!.trim();
  }
  return undefined;
}

// ------------------------------------------------------------ the table

type Role = 'date' | 'text' | 'ref' | 'out' | 'in' | 'amount' | 'balance';

const ROLE: [RegExp, Role][] = [
  [/^(date|tarikh)$/i, 'date'],
  [/^(description|descriptions|diskripsi|deskripsi|details|butiran|particulars|transaction\/description|keterangan)$/i, 'text'],
  [/^(cheque|cek|chq|reference|rujukan|ref)$/i, 'ref'],
  [/^(withdrawals?|debits?|pengeluaran|keluar|dr)$/i, 'out'],
  [/^(deposits?|credits?|simpanan|kemasukan|masuk|kredit|cr)$/i, 'in'],
  [/^(amount|amaun|jumlah)$/i, 'amount'],
  [/^(balance|baki)$/i, 'balance'],
];

interface Column {
  role: Role;
  x: number;
  x2: number;
}

const bare = (t: string) => t.replace(/[():/.]+$|^[(/]+/g, '').replace(/\(rm\)/i, '');

function roleOf(t: string): Role | undefined {
  const s = bare(t);
  return ROLE.find(([re]) => re.test(s))?.[1];
}

/** The columns named in a heading, or null when the line is not one. A two-line heading (Malay over English) is read together. */
function headingAt(lines: readonly Line[], i: number): Column[] | null {
  const hits = (l: Line | undefined) => (l && !l.words.some((w) => readMoney(w.t)) ? l.words.flatMap((w) => (roleOf(w.t) ? [{ role: roleOf(w.t)!, x: w.x, x2: w.x2 }] : [])) : []);
  const own = hits(lines[i]);
  if (new Set(own.map((c) => c.role)).size < 2) return null;
  const cols = [...own];
  for (const j of [i - 1, i + 1]) {
    const l = lines[j];
    if (l && l.page === lines[i]!.page && Math.abs(l.y - lines[i]!.y) < lines[i]!.h * 2.6) cols.push(...hits(l));
  }
  // "Transaction amount" or "Debit card" in running text is not a heading: it needs a date or a balance next to an amount.
  const has = (r: Role) => cols.some((c) => c.role === r);
  if (!(has('out') || has('in') || has('amount')) || !(has('date') || has('balance') || has('text'))) return null;
  return cols;
}

function columnOf(w: Word, cols: readonly Column[]): Role | undefined {
  let best: { role: Role; d: number } | undefined;
  for (const c of cols) {
    if (c.role === 'date') continue;
    const d = Math.min(Math.abs(w.x2 - c.x2), Math.abs((w.x + w.x2) / 2 - (c.x + c.x2) / 2), w.x < c.x2 && w.x2 > c.x ? 4 : Infinity);
    if (!best || d < best.d) best = { role: c.role, d };
  }
  return best && best.d < 70 ? best.role : undefined;
}

/** Summary lines: never a transaction. */
const SUMMARY =
  /^\W*(beginning|opening|closing|ending|previous|ledger|available|total|sub-?total|grand|jumlah|baki|balance|bal\b|b\/f|c\/f|minimum|bayaran minimum|credit limit|statement balance|entry date|transaction date)/i;
const OPENING = /beginning|opening|b\/f|brought|previous|baki (awal|permulaan)|baki dibawa ke hadapan/i;
const FAILED = /\b(failed|unsuccessful|gagal|declined|cancelled|dibatalkan)\b/i;
const LONG_NUMBER = /^[*xX#:]*[\dxX*-]*\d[\dxX*-]{5,}\W*$/;
const FURNITURE = /^(page|muka surat|mukasurat|note|nota|perhatian|important|please|sila|this statement|penyata ini|www\.|http|\*{3,}|_{3,}|-{3,}|continued|bersambung|end of)/i;

interface Draft {
  date: string;
  time?: string;
  lines: string[];
  monies: { m: Money; role?: Role }[];
  /** Where it was last added to, so a far line is not glued on. */
  page: number;
  y: number;
  h: number;
}

/** Text of a line without its date, amounts and long numbers. */
const wording = (words: readonly Word[]) =>
  words
    .map((w) => w.t)
    .filter((t) => !LONG_NUMBER.test(t))
    .join(' ')
    .trim();

export function readLines(lines: readonly Line[], today: string, fileName = ''): BankText {
  const flat = lines.map((l) => l.words.map((w) => w.t).join(' '));
  const text = flat.join('\n');
  const asOf = statementDay(text, today);

  // The same words at the same height on most pages are the page's foot, but only below its last
  // transaction: higher up it is a shop you went to more than once.
  const seen = new Map<string, Set<number>>();
  const spot = (l: Line, i: number) => `${Math.round(l.y / 3)}|${flat[i]!.replace(/\d+/g, '')}`;
  lines.forEach((l, i) => {
    const k = spot(l, i);
    seen.set(k, (seen.get(k) ?? new Set()).add(l.page));
  });
  const pages = new Set(lines.map((l) => l.page)).size;
  const again = (i: number) => (seen.get(spot(lines[i]!, i))?.size ?? 0) > Math.max(1, pages / 2);
  const last = new Map<number, number>();
  lines.forEach((l, i) => {
    if (dateAt(l.words, 0, asOf) || (!again(i) && l.words.some((w) => readMoney(w.t)))) last.set(l.page, i);
  });

  let cols: Column[] = [];
  let first = lines.length;
  let day: string | null = null;
  let openingSen: number | undefined;
  let left = 0;
  let amounts = 0;
  const drafts: Draft[] = [];
  let cur: Draft | null = null;

  lines.forEach((line, i) => {
    const heading = headingAt(lines, i);
    if (heading) {
      cols = heading;
      cur = null;
      return;
    }
    let words = joinMoney(line.words);
    // "1  01/12/2026 …": a row number in front of the date.
    let at = dateAt(words, 0, asOf);
    if (!at && words.length > 2 && /^\d{1,4}[.)]?$/.test(words[0]!.t)) {
      at = dateAt(words, 1, asOf);
      if (at) words = words.slice(1);
    }
    let date = at?.iso;
    if (at) {
      words = words.slice(at.used);
      // Posting date and transaction date: the day it happened is the earlier one.
      const second = dateAt(words, 0, asOf);
      if (second && Math.abs(Date.parse(second.iso) - Date.parse(at.iso)) < 15 * 86400000) {
        words = words.slice(second.used);
        if (second.iso < at.iso) date = second.iso;
      }
    }
    let time: string | undefined;
    words = words.filter((w, k, all) => {
      const t = readTime(w.t, all[k + 1]?.t);
      if (t) time ??= t;
      return !t && !(/^(am|pm)$/i.test(w.t) && readTime(all[k - 1]?.t ?? ''));
    });

    const monies: { m: Money; role?: Role }[] = [];
    const rest: Word[] = [];
    for (const w of words) {
      const m = readMoney(w.t);
      const role = cols.length ? columnOf(w, cols) : undefined;
      if (m && (!cols.length || (role && role !== 'text' && role !== 'ref'))) {
        if (m.sen > 0 || role === 'balance') monies.push({ m, role });
      } else if (!(role === 'ref' && /\d/.test(w.t))) rest.push(w);
    }
    const said = wording(rest);

    if (SUMMARY.test(said) && (monies.length || !cur)) {
      if (monies.length && OPENING.test(said) && !drafts.length) openingSen = signedSen(monies.at(-1)!.m);
      cur = null;
      return;
    }
    if (date) {
      day = date;
      if (drafts.length === 0) first = Math.min(first, i);
    }
    const spends = monies.some((x) => x.role !== 'balance');
    if (spends) amounts++;
    if (date || (spends && day && (!cur || cur.monies.length > 0))) {
      if (!date && !said && !cols.length) return;
      cur = { date: day!, time, lines: said ? [said] : [], monies, page: line.page, y: line.y, h: line.h };
      drafts.push(cur);
      if (rest[0] && !left) left = rest[0].x;
      return;
    }
    if (!cur) return;
    // More of the same transaction: straight below it, in the same column, and not the foot of the page.
    if (line.page !== cur.page || line.y - cur.y > Math.max(cur.h, line.h) * 2.6 || cur.lines.length > 5) {
      cur = null;
      return;
    }
    cur.y = line.y;
    if (time) cur.time ??= time;
    if (monies.length && !cur.monies.length) cur.monies = monies;
    if (!said || FURNITURE.test(said) || said.length > 90 || (i > (last.get(line.page) ?? -1) && again(i))) return;
    if (left && rest[0] && rest[0].x < left - 14) return;
    cur.lines.push(said);
  });

  // Above the first transaction: whose statement it is. Below it, the names are other people's.
  const headText = flat.slice(0, first).join('\n');
  const holder = holderIn(lines.slice(0, first));
  const card = /credit card|kad kredit|card statement|penyata kad/i.test(headText) && /minimum|credit limit|had kredit/i.test(text);
  const found = drafts.filter((d) => d.monies.length && !FAILED.test(d.lines.join(' ')));
  const named = cols.some((c) => c.role === 'balance' || c.role === 'amount' || c.role === 'out' || c.role === 'in');
  const read = settle(found.map((d) => toRow(d, card, named)), openingSen, card, named);
  // No heading and the last figure is not a balance after all (a foreign amount next to the RM one): use the last figure.
  const rows = !named && read.checked > 1 && read.right / read.checked < 0.5 ? settle(found.map((d) => toRow({ ...d, monies: d.monies.slice(-1) }, card, true)), undefined, card, true) : read;

  return {
    rows: rows.rows,
    bank: bankIn(headText) ?? bankIn(fileName),
    card,
    ...(rows.checked ? { addsUp: rows.right === rows.checked, closingSen: rows.closingSen } : {}),
    ...(holder ? { holder } : {}),
    missed: Math.max(0, amounts - rows.rows.length),
  };
}

const signedSen = (m: Money) => (m.sign < 0 ? -m.sen : m.sen);

/** Words that say money came in, for a line that prints no direction at all. */
const COMES_IN = /\b(cr|credit|deposit|received|from|fr|salary|gaji|payroll|refund|reversal|cashback|interest|dividend|dividen|profit|hibah|incoming|terima)\b/i;

interface Loose extends BankRow {
  /** Only a guess so far: the balance may turn it round. */
  guess: boolean;
}

function toRow(d: Draft, card: boolean, named: boolean): Loose {
  const out = d.monies.find((x) => x.role === 'out');
  const into = d.monies.find((x) => x.role === 'in');
  let balance = d.monies.find((x) => x.role === 'balance')?.m;
  let amount = out?.m ?? into?.m ?? d.monies.find((x) => x.role === 'amount')?.m;
  if (!amount) {
    const plain = d.monies.filter((x) => x.role !== 'balance').map((x) => x.m);
    if (!named && plain.length > 1) balance ??= plain.pop();
    amount = plain.at(-1);
  }
  const words = d.lines.join(' ');
  const sign = amount?.sign ?? 0;
  const byColumn = !!(out ? !into : into);
  const kind: Way = sign && !byColumn ? (sign < 0 ? 'expense' : 'income') : out && !into ? 'expense' : into && !out ? 'income' : !card && COMES_IN.test(words) ? 'income' : 'expense';
  const known = sign !== 0 || byColumn || card;
  return {
    date: d.date,
    ...(d.time ? { time: d.time } : {}),
    lines: d.lines,
    sen: amount?.sen ?? 0,
    kind,
    ...(balance ? { balanceSen: signedSen(balance) } : {}),
    sure: known,
    guess: !known,
  };
}

/** Goes down the running balance. Lines that only had a guess get the direction that fits. */
function walk(rows: readonly Loose[], opening: number | undefined): { rows: Loose[]; checked: number; right: number; closingSen?: number } {
  const out = rows.map((r) => ({ ...r }));
  let before = opening;
  let open: Loose[] = [];
  let checked = 0;
  let right = 0;
  const signed = (r: Loose, flip = false) => ((r.kind === 'income') !== flip ? r.sen : -r.sen);
  for (const r of out) {
    open.push(r);
    if (r.balanceSen === undefined) continue;
    if (before !== undefined) {
      const change = r.balanceSen - before;
      checked += open.length;
      const loose = open.filter((x) => x.guess);
      let fits = open.reduce((s, x) => s + signed(x), 0) === change;
      if (!fits && loose.length && loose.length <= 12)
        for (let mask = 1; mask < 1 << loose.length && !fits; mask++) {
          const flips = new Set(loose.filter((_, k) => mask & (1 << k)));
          if (open.reduce((s, x) => s + signed(x, flips.has(x)), 0) !== change) continue;
          for (const x of flips) x.kind = x.kind === 'income' ? 'expense' : 'income';
          fits = true;
        }
      if (fits) {
        right += open.length;
        for (const x of open) x.sure = true;
      } else for (const x of open) x.off = true;
    }
    before = r.balanceSen;
    open = [];
  }
  return { rows: out, checked, right, closingSen: before };
}

/** The same check for rows that were read some other way (a screenshot). */
export function proveRows(rows: readonly BankRow[], card = false): Pick<BankText, 'rows' | 'addsUp' | 'closingSen'> {
  const read = settle(rows.map((r) => ({ ...r, guess: !r.sure })), undefined, card, true);
  return { rows: read.rows, ...(read.checked ? { addsUp: read.right === read.checked, closingSen: read.closingSen } : {}) };
}

/** The balance runs down the page, or up it when the newest line is printed first. */
function settle(rows: readonly Loose[], opening: number | undefined, card: boolean, named: boolean): { rows: BankRow[]; checked: number; right: number; closingSen?: number } {
  const real = rows.filter((r) => r.sen > 0);
  const down = walk(real, opening);
  const up = walk([...real].reverse(), undefined);
  const best = up.right > down.right ? { ...up, rows: [...up.rows].reverse() } : down;
  // Hardly anything fits: that column is no running balance (a card's "amount in RM"), so it proves nothing.
  const proof = best.checked > 0 && best.right / best.checked >= 0.5;
  return {
    checked: proof || (!named && !card) ? best.checked : 0,
    right: best.right,
    ...(proof ? { closingSen: best.closingSen } : {}),
    rows: best.rows.map(({ guess: _guess, off, ...r }) => ({ ...r, ...(off && proof ? { off: true } : {}) })),
  };
}

// ------------------------------------------------------------ CSV

/** Rows and cells of a CSV: quotes, and whichever of , ; tab | the file uses. */
export function csvCells(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const start = src.split(/\r?\n/).slice(0, 30).join('\n').replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t', '|'].map((c) => ({ c, n: start.split(c).length })).sort((a, b) => b.n - a.n)[0]!.c;
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') cell += src[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === sep || c === '\n') {
      rows.at(-1)!.push(cell.trim());
      cell = '';
      if (c === '\n') rows.push([]);
    } else if (c !== '\r') cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

type CsvRole = Role | 'time' | 'way' | 'status';

function csvRole(head: string): CsvRole | undefined {
  const h = head.toLowerCase().replace(/[^a-z/ ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h) return undefined;
  if (/\btime\b|masa/.test(h) && !/date/.test(h)) return 'time';
  if (/date|tarikh/.test(h)) return 'date';
  if (/balance|baki/.test(h)) return 'balance';
  if (/^(debit ?\/ ?credit|dr ?\/ ?cr|cr ?\/ ?dr|d ?\/ ?c|credit ?\/ ?debit)$|in ?\/ ?out|direction/.test(h)) return 'way';
  if (/status/.test(h)) return 'status';
  if (/withdraw|debit|money out|paid out|keluar/.test(h) && !/card/.test(h)) return 'out';
  if (/deposit|credit|money in|paid in|masuk/.test(h) && !/card/.test(h)) return 'in';
  if (/amount|amaun|jumlah|\brm\b|\bmyr\b|value/.test(h)) return 'amount';
  if (/desc|detail|particular|butiran|merchant|recipient|beneficiary|payee|sender|remark|catatan|type|name|transaction|note/.test(h)) return 'text';
  if (/ref|rujukan|cheque/.test(h)) return 'ref';
  return undefined;
}

/** A CSV amount may leave out the sen ("50" or "50.5"). */
function csvMoney(cell: string): Money | null {
  const s = cell.replace(/\s+/g, '');
  const full = /^([^\d]*)([\d,]*)(?:\.(\d{0,2})\d*)?([^\d]*)$/.exec(s);
  if (!full || !/\d/.test(s)) return null;
  return readMoney(`${full[1]}${full[2] || '0'}.${(full[3] ?? '').padEnd(2, '0')}${full[4]}`);
}

export function readCsv(text: string, today: string, fileName = ''): BankText {
  const table = csvCells(text);
  const asOf = statementDay(text, today);
  const headAt = table.findIndex((r) => {
    const roles = r.map(csvRole);
    return roles.includes('date') && roles.some((x) => x === 'amount' || x === 'out' || x === 'in') && !r.some((c) => readDate(c, asOf));
  });
  const roles: (CsvRole | undefined)[] = headAt >= 0 ? table[headAt]!.map(csvRole) : [];
  const drafts: Loose[] = [];
  let opening: number | undefined;
  for (const cells of table.slice(headAt + 1)) {
    const get = (r: CsvRole) => cells.filter((_, i) => roles[i] === r).filter(Boolean);
    let day: string | null = null;
    let time: string | undefined;
    const said: string[] = [];
    const d: Draft = { date: '', lines: [], monies: [], page: 0, y: 0, h: 0 };
    cells.forEach((cell, i) => {
      if (!cell) return;
      const role = roles[i];
      const [firstWord = '', ...more] = cell.split(/\s+/);
      const asDate = role === undefined || role === 'date' ? (readDate(cell, asOf) ?? (TIME.test(more[0] ?? '') ? readDate(firstWord, asOf) : null)) : null;
      if (asDate) {
        day = !day || asDate < day ? asDate : day;
        const t = more.length ? readTime(more[0]!, more[1]) : null;
        if (t) time ??= t;
        return;
      }
      if (role === 'time' || (!role && TIME.test(cell))) {
        time ??= readTime(firstWord, more[0]) ?? undefined;
        return;
      }
      if (role === 'way' || role === 'status' || role === 'ref' || role === 'date') return;
      const money = role === 'text' ? null : roles.length ? csvMoney(cell) : readMoney(cell);
      if (money) {
        if (money.sen > 0 || role === 'balance') d.monies.push({ m: money, role: role as Role | undefined });
      } else if (role === 'text' || !roles.length) said.push(cell);
    });
    const words = said.join(' ');
    if (SUMMARY.test(words)) {
      if (OPENING.test(words) && d.monies.length && !drafts.length) opening = signedSen(d.monies.at(-1)!.m);
      continue;
    }
    if (!day || !d.monies.length || FAILED.test(get('status').join(' '))) continue;
    const way = get('way')[0];
    const row = toRow({ ...d, date: day, time, lines: said.map((s) => wording(s.split(/\s+/).map((t) => ({ x: 0, x2: 0, t })))).filter(Boolean) }, false, roles.length > 0);
    if (way && /^(d|c)/i.test(way)) Object.assign(row, { kind: /^d/i.test(way) ? 'expense' : 'income', sure: true, guess: false });
    drafts.push(row);
  }
  // One amount column that uses a minus for money out: the ones without a minus came in.
  if (drafts.some((r) => r.sure && r.kind === 'expense') && !roles.some((r) => r === 'out' || r === 'in' || r === 'way'))
    for (const r of drafts) if (r.guess) Object.assign(r, { kind: 'income', guess: false, sure: true });
  const read = settle(drafts, opening, false, roles.length > 0);
  return {
    rows: read.rows,
    bank: bankIn(table.slice(0, Math.max(headAt, 0)).flat().join(' ')) ?? bankIn(fileName),
    card: false,
    ...(read.checked ? { addsUp: read.right === read.checked, closingSen: read.closingSen } : {}),
  };
}
