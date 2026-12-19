// Pure helpers for the add expense / income sheet: calculator, day stepping, place names and the
// member's saved money lists (custom categories, payment methods, accounts). Unit tested in tests/money.
import { addDaysIso } from './money';
import { formatPriceInput } from './price';

// ------------------------------------------------------------ calculator

/**
 * Evaluates a simple sum like "12.50+3", "4×2.5" or "100÷3" with normal precedence (× ÷ before + −).
 * A trailing operator is ignored ("12+" = 12). Returns the result rounded to 2 dp, or null if the
 * text isn't a valid sum (or divides by zero).
 */
export function evalExpression(src: string): number | null {
  const s = src
    .replace(/×|x|X/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .replace(/[+\-*/]+$/, '');
  if (!s) return null;
  const nums: number[] = [];
  const ops: string[] = [];
  let i = 0;
  let expectNum = true;
  while (i < s.length) {
    if (expectNum) {
      let j = i;
      if (s[j] === '-' || s[j] === '+') j++;
      const m = /^\d*\.?\d*/.exec(s.slice(j))?.[0] ?? '';
      if (!/\d/.test(m)) return null;
      const n = Number(s.slice(i, j + m.length));
      if (!Number.isFinite(n)) return null;
      nums.push(n);
      i = j + m.length;
      expectNum = false;
    } else {
      const c = s[i]!;
      if (!'+-*/'.includes(c)) return null;
      ops.push(c);
      i++;
      expectNum = true;
    }
  }
  if (expectNum || !nums.length) return null;
  // × and ÷ first.
  const terms: number[] = [nums[0]!];
  const adds: string[] = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k]!;
    const b = nums[k + 1]!;
    if (op === '*' || op === '/') {
      const a = terms.pop()!;
      if (op === '/' && b === 0) return null;
      terms.push(op === '*' ? a * b : a / b);
    } else {
      adds.push(op);
      terms.push(b);
    }
  }
  let out = terms[0]!;
  for (let k = 0; k < adds.length; k++) out = adds[k] === '+' ? out + terms[k + 1]! : out - terms[k + 1]!;
  if (!Number.isFinite(out)) return null;
  return Math.round(out * 100) / 100;
}

/** True when the text has an operator in it (so it's a sum, not just a number). */
export function isSum(src: string): boolean {
  return /\d\s*[+\-*/×÷−]\s*[\d.]/.test(src.replace(/^[-−]/, ''));
}

/** Appends one calculator key to an expression, keeping it well formed. */
export function pressKey(expr: string, key: string): string {
  const OPS = '+−×÷';
  if (key === 'C') return '';
  if (key === '⌫') return expr.slice(0, -1);
  if (OPS.includes(key)) {
    if (!expr) return '';
    const last = expr.slice(-1);
    if (OPS.includes(last) || last === '.') return expr.slice(0, -1) + key;
    return expr + key;
  }
  if (expr.length >= 32) return expr;
  const segment = expr.split(/[+−×÷]/).pop() ?? '';
  if (key === '.') {
    if (segment.includes('.')) return expr;
    return expr + (segment === '' ? '0.' : '.');
  }
  if (/^\d$/.test(key)) {
    const dot = segment.indexOf('.');
    if (dot >= 0 && segment.length - dot > 2) return expr; // 2 dp max
    if (segment === '0') return expr.slice(0, -1) + key;
    return expr + key;
  }
  return expr;
}

/** Keeps a typed amount to digits and one decimal point, max 2 dp ("12,5" -> "12.5"). */
export function cleanAmount(input: string): string {
  const s = input.replace(/,/g, '.').replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot < 0) return s.slice(0, 9);
  return (s.slice(0, dot).slice(0, 9) || '0') + '.' + s.slice(dot + 1).replace(/\./g, '').slice(0, 2);
}

/** A result as text for the amount field, always two decimals: "15.5" -> "15.50", "12" -> "12.00". */
export function amountText(n: number): string {
  if (!(n > 0)) return '';
  return formatPriceInput(n);
}

// ------------------------------------------------------------ dates

/** Steps an ISO date by `delta` days, never past `max` (when given). */
export function stepDay(iso: string, delta: number, max?: string): string {
  const next = addDaysIso(iso, delta);
  return max && next > max ? max : next;
}

/** Can the "next day" arrow move forward from `iso`? */
export function canStepNext(iso: string, max?: string): boolean {
  return !max || iso < max;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "18 Dec 2026" from YYYY-MM-DD, with "Today" / "Yesterday" relative to `today`. */
export function dayLabel(iso: string, today?: string): string {
  if (today && iso === today) return 'Today';
  if (today && iso === addDaysIso(today, -1)) return 'Yesterday';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "10:29 AM" from "HH:MM". */
export function timeLabel12(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (h == null || m == null || Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

// ------------------------------------------------------------ places

/** A short place name from a Nominatim reverse-geocode result, e.g. "Restoran Ali, Bangsar". */
export function shortPlaceName(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const o = result as { name?: string; display_name?: string; address?: Record<string, string> };
  const a = o.address ?? {};
  const first = o.name || a.amenity || a.shop || a.building || a.tourism || a.road || a.neighbourhood || '';
  const area = a.suburb || a.neighbourhood || a.city_district || a.town || a.city || a.village || a.county || a.state || '';
  if (first && area && first !== area) return `${first}, ${area}`;
  if (first || area) return first || area;
  return (o.display_name ?? '').split(',').slice(0, 2).map((s) => s.trim()).filter(Boolean).join(', ');
}

// ------------------------------------------------------------ saved lists

export interface CustomCat {
  name: string;
  /** Key into the icon set (see pages/money/catIcons). */
  icon?: string;
}

/** Per-member money lists, saved as JSON on the member's FoodProfiles row so they sync. */
export interface MoneyPrefs {
  expenseCats?: CustomCat[];
  incomeCats?: CustomCat[];
  /** Built-in (or old) categories the member removed. */
  hiddenExpenseCats?: string[];
  hiddenIncomeCats?: string[];
  payments?: string[];
  accounts?: string[];
  /** Payment / account names the member removed (hidden even if past entries use them). */
  hiddenPayments?: string[];
  hiddenAccounts?: string[];
  /** Preselected on new entries and the food "Paid with" field ('' = none). */
  defaultPayment?: string;
  defaultAccount?: string;
}

export type EntryKind = 'expense' | 'income';

export interface CatOption {
  name: string;
  icon?: string;
  custom: boolean;
}

const lc = (s: string) => s.trim().toLowerCase();

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()) : [];
}

function catArr(v: unknown): CustomCat[] {
  if (!Array.isArray(v)) return [];
  const out: CustomCat[] = [];
  for (const c of v) {
    if (c && typeof c === 'object' && typeof (c as CustomCat).name === 'string' && (c as CustomCat).name.trim()) {
      const icon = (c as CustomCat).icon;
      out.push({ name: (c as CustomCat).name.trim(), ...(typeof icon === 'string' && icon ? { icon } : {}) });
    }
  }
  return out;
}

/** Whatever came back from the Sheet, as a safe MoneyPrefs. */
export function normalizePrefs(v: unknown): MoneyPrefs {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return {
    expenseCats: catArr(o.expenseCats),
    incomeCats: catArr(o.incomeCats),
    hiddenExpenseCats: strList(o.hiddenExpenseCats),
    hiddenIncomeCats: strList(o.hiddenIncomeCats),
    payments: strList(o.payments),
    accounts: strList(o.accounts),
    hiddenPayments: strList(o.hiddenPayments),
    hiddenAccounts: strList(o.hiddenAccounts),
    defaultPayment: typeof o.defaultPayment === 'string' ? o.defaultPayment.trim() : '',
    defaultAccount: typeof o.defaultAccount === 'string' ? o.defaultAccount.trim() : '',
  };
}

const catsKey = (k: EntryKind) => (k === 'expense' ? 'expenseCats' : 'incomeCats') as 'expenseCats' | 'incomeCats';
const hiddenKey = (k: EntryKind) => (k === 'expense' ? 'hiddenExpenseCats' : 'hiddenIncomeCats') as 'hiddenExpenseCats' | 'hiddenIncomeCats';

/** Built-ins (minus hidden), then the member's own, then ones used before. Case-insensitive, no repeats. */
export function catOptions(builtIn: readonly string[], prefs: MoneyPrefs, kind: EntryKind, used: (string | undefined)[] = []): CatOption[] {
  const hidden = new Set((prefs[hiddenKey(kind)] ?? []).map(lc));
  const customs = prefs[catsKey(kind)] ?? [];
  const customByKey = new Map(customs.map((c) => [lc(c.name), c]));
  const seen = new Set<string>();
  const out: CatOption[] = [];
  const add = (o: CatOption) => {
    const k = lc(o.name);
    if (!k || seen.has(k) || hidden.has(k)) return;
    seen.add(k);
    out.push(o);
  };
  // A custom category with a built-in's name takes its place (e.g. a renamed case or a new icon).
  for (const b of builtIn) {
    const c = customByKey.get(lc(b));
    add(c ? { name: c.name, icon: c.icon, custom: true } : { name: b, custom: false });
  }
  for (const c of customs) add({ name: c.name, icon: c.icon, custom: true });
  for (const u of used) if (u) add({ name: u.trim(), custom: false });
  return out;
}

export function addCat(prefs: MoneyPrefs, kind: EntryKind, name: string, icon?: string): MoneyPrefs {
  const n = name.trim();
  if (!n) return prefs;
  const list = (prefs[catsKey(kind)] ?? []).filter((c) => lc(c.name) !== lc(n));
  return {
    ...prefs,
    [catsKey(kind)]: [...list, { name: n, ...(icon ? { icon } : {}) }],
    [hiddenKey(kind)]: (prefs[hiddenKey(kind)] ?? []).filter((h) => lc(h) !== lc(n)),
  };
}

/** Renames a category in the list (past entries keep their old name). A built-in becomes a custom one. */
export function renameCat(prefs: MoneyPrefs, kind: EntryKind, from: string, to: string, icon?: string): MoneyPrefs {
  const n = to.trim();
  const f = from.trim();
  if (!n || n === f) return prefs;
  const list = prefs[catsKey(kind)] ?? [];
  const existing = list.find((c) => lc(c.name) === lc(f));
  const iconKey = existing?.icon ?? icon;
  const renamed: CustomCat = { name: n, ...(iconKey ? { icon: iconKey } : {}) };
  const nextList = existing
    ? list.filter((c) => c === existing || lc(c.name) !== lc(n)).map((c) => (c === existing ? renamed : c))
    : [...list.filter((c) => lc(c.name) !== lc(n)), renamed];
  let hidden = (prefs[hiddenKey(kind)] ?? []).filter((h) => lc(h) !== lc(n));
  if (lc(f) !== lc(n)) hidden = [...hidden.filter((h) => lc(h) !== lc(f)), f];
  return { ...prefs, [catsKey(kind)]: nextList, [hiddenKey(kind)]: hidden };
}

export function removeCat(prefs: MoneyPrefs, kind: EntryKind, name: string): MoneyPrefs {
  const n = name.trim();
  return {
    ...prefs,
    [catsKey(kind)]: (prefs[catsKey(kind)] ?? []).filter((c) => lc(c.name) !== lc(n)),
    [hiddenKey(kind)]: [...(prefs[hiddenKey(kind)] ?? []).filter((h) => lc(h) !== lc(n)), n],
  };
}

/** Sets a category's icon (a built-in one becomes a custom one with that icon). */
export function setCatIcon(prefs: MoneyPrefs, kind: EntryKind, name: string, icon: string): MoneyPrefs {
  const list = prefs[catsKey(kind)] ?? [];
  const n = name.trim();
  if (!n) return prefs;
  if (list.some((c) => lc(c.name) === lc(n))) return { ...prefs, [catsKey(kind)]: list.map((c) => (lc(c.name) === lc(n) ? { ...c, icon } : c)) };
  return addCat(prefs, kind, n, icon);
}

/** Adds a name to a list if it isn't there yet (case-insensitive). */
export function addName(list: string[] | undefined, name: string): string[] {
  const n = name.trim();
  const cur = list ?? [];
  if (!n || cur.some((x) => lc(x) === lc(n))) return cur;
  return [...cur, n];
}

/** Distinct names in first-seen order, blanks dropped. */
export function uniqueNames(...lists: (string | undefined)[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const v of list) {
      const t = (v ?? '').trim();
      if (t && !seen.has(lc(t))) {
        seen.add(lc(t));
        out.push(t);
      }
    }
  }
  return out;
}

export const PAYMENT_CHIPS = ['Cash', 'QR', 'Card', 'Bank'] as const;

/** Extra payment chips after Cash / QR / Card / Bank: saved ones, ones used before, and the current value. */
export function extraPayments(prefs: MoneyPrefs, used: (string | undefined)[], current?: string): string[] {
  const preset = new Set(PAYMENT_CHIPS.map((p) => p.toLowerCase()));
  const hidden = new Set((prefs.hiddenPayments ?? []).map(lc));
  return uniqueNames(prefs.payments ?? [], used.filter((u) => !hidden.has(lc(u ?? ''))), [current]).filter((p) => !preset.has(lc(p)));
}

/** Account chips: saved ones, ones used before (unless removed), and the current value. */
export function accountOptions(prefs: MoneyPrefs, used: (string | undefined)[], current?: string): string[] {
  const hidden = new Set((prefs.hiddenAccounts ?? []).map(lc));
  return uniqueNames(prefs.accounts ?? [], used.filter((u) => !hidden.has(lc(u ?? ''))), [current]);
}

export type NameListKind = 'payments' | 'accounts';
const hiddenNameKey = (k: NameListKind) => (k === 'payments' ? 'hiddenPayments' : 'hiddenAccounts') as 'hiddenPayments' | 'hiddenAccounts';
const defaultKey = (k: NameListKind) => (k === 'payments' ? 'defaultPayment' : 'defaultAccount') as 'defaultPayment' | 'defaultAccount';

/** Sets the default payment method and account ('' clears one). */
export function setDefaultPayment(prefs: MoneyPrefs, payment: string, account: string): MoneyPrefs {
  return { ...prefs, defaultPayment: payment.trim(), defaultAccount: account.trim() };
}

/** "QR · Maybank", "QR", "Maybank" or '' for the default payment. */
export function defaultPaymentLabel(prefs: MoneyPrefs): string {
  return [prefs.defaultPayment, prefs.defaultAccount].filter((x) => x && x.trim()).join(' · ');
}

/** Saves a payment / account name (and un-hides it if it was removed before). */
export function saveName(prefs: MoneyPrefs, kind: NameListKind, name: string): MoneyPrefs {
  const n = name.trim();
  if (!n) return prefs;
  return { ...prefs, [kind]: addName(prefs[kind], n), [hiddenNameKey(kind)]: (prefs[hiddenNameKey(kind)] ?? []).filter((h) => lc(h) !== lc(n)) };
}

/** Removes a payment / account chip (past entries keep the name). */
export function removeName(prefs: MoneyPrefs, kind: NameListKind, name: string): MoneyPrefs {
  const n = name.trim();
  if (!n) return prefs;
  const hidden = (prefs[hiddenNameKey(kind)] ?? []).filter((h) => lc(h) !== lc(n));
  const def = defaultKey(kind);
  return {
    ...prefs,
    [kind]: (prefs[kind] ?? []).filter((x) => lc(x) !== lc(n)),
    [hiddenNameKey(kind)]: [...hidden, n],
    ...(lc(prefs[def] ?? '') === lc(n) ? { [def]: '' } : {}),
  };
}

/** Renames a payment / account chip in place (past entries keep the old name). */
export function renameName(prefs: MoneyPrefs, kind: NameListKind, from: string, to: string): MoneyPrefs {
  const f = from.trim();
  const n = to.trim();
  if (!n || n === f) return prefs;
  const list = prefs[kind] ?? [];
  const at = list.findIndex((x) => lc(x) === lc(f));
  const rest = list.filter((x, i) => i === at || lc(x) !== lc(n));
  const next = at >= 0 ? rest.map((x) => (lc(x) === lc(f) ? n : x)) : [...rest, n];
  let hidden = (prefs[hiddenNameKey(kind)] ?? []).filter((h) => lc(h) !== lc(n));
  if (lc(f) !== lc(n)) hidden = [...hidden.filter((h) => lc(h) !== lc(f)), f];
  const def = defaultKey(kind);
  return { ...prefs, [kind]: next, [hiddenNameKey(kind)]: hidden, ...(lc(prefs[def] ?? '') === lc(f) ? { [def]: n } : {}) };
}
