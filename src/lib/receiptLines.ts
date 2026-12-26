// Pure helpers for scanned receipt lines: matching to inventory (learned names, barcode, fuzzy),
// pack sizes, discount spreading, duplicate receipts, shopping ticks and a tolerant reader for
// the AI reply. Re-exported from ./receipt, so import them from '@/lib/receipt'.
import { isFeeLine, matchItem, similarity, MATCH_THRESHOLD, type ParsedReceipt, type ReceiptLine } from './receipt';
import { codeKey } from './barcode';
import { dayKey } from './food/time';
import type { Item, Op, ShoppingEntry, Tables } from './types';

// ---- Names ----

/**
 * A receipt line name reduced to what identifies the product, for exact matching on later scans:
 * lowercase, no prices, no barcodes / article codes, no punctuation or tax flags.
 * "MUNCHYS OATKRUNCH 208G  7.49 SR" -> "munchys oatkrunch 208g". Pack sizes stay.
 */
export function normaliseReceiptName(raw: string | undefined | null): string {
  let s = String(raw ?? '').toLowerCase();
  s = s.replace(/\brm\s*\d+(?:[.,]\d+)?/g, ' '); // "RM7.49"
  s = s.replace(/(^|\s)-?\d+[.,]\d{2}(?=\s|$)/g, ' '); // bare prices "7.49"
  s = s.replace(/\b\d{5,}\b/g, ' '); // barcodes, article codes
  s = s.replace(/[#*@]\s*\d+/g, ' '); // "#123", "*2"
  s = s.replace(/(\d)[.,](\d)/g, '$1\u0000$2'); // keep "1.5l"
  s = s.replace(/[^a-z0-9\u0000\s]/g, ' ').replace(/\u0000/g, '.');
  s = s.replace(/\s+/g, ' ').trim();
  // Trailing SST / tax flags printed after the price ("SR", "ZR", "S", "Z", "T").
  for (let i = 0; i < 2; i++) s = s.replace(/\s(?:sr|zr|es|s|z|t)$/, '').trim();
  return s;
}

function namesOf(item: Item): string[] {
  return Array.isArray(item.receiptNames) ? item.receiptNames.filter((n): n is string => typeof n === 'string' && !!n) : [];
}

/** `reader`: the receipt reader picked it from the household's own list. */
export type MatchHow = 'learned' | 'barcode' | 'reader' | 'fuzzy';

export interface ReceiptMatch {
  item: Item;
  /** 0..1 (1 for learned and barcode hits). */
  score: number;
  how: MatchHow;
  /** Ask "Is this …?" before restocking: only when the name leaves room for doubt. */
  confirm: boolean;
}

/** A name this close, with nothing else near it, is the item: no need to ask. */
const SURE = 0.85;
const CLEAR = 0.15;

/** Both have a printed size and it is not the same one: Milo 1kg is not Milo 400g. */
function otherSize(line: { name: string; rawName?: string }, item: Item): boolean {
  const a = parsePackSize(line.rawName) ?? parsePackSize(line.name);
  const b = parsePackSize(item.name);
  const x = a?.grams ?? a?.ml;
  const y = b?.grams ?? b?.ml ?? item.packG;
  return !!x && !!y && (x / y > 1.1 || x / y < 0.9);
}

/**
 * Which inventory item a receipt line is. In order: a receipt name confirmed before (exact, normalised),
 * the barcode when the line has one, the item the same line went to last time (`beforeId`), the item the reader pointed
 * at, then the closest name. Archived items are skipped.
 */
export function matchReceiptLine(line: { name: string; rawName?: string; barcode?: string; itemId?: string; beforeId?: string }, items: Item[]): ReceiptMatch | null {
  const active = items.filter((i) => !i.archived);
  const keys = [...new Set([line.rawName, line.name].map(normaliseReceiptName).filter(Boolean))];
  if (keys.length) {
    const learned = active.find((i) => namesOf(i).some((n) => keys.includes(normaliseReceiptName(n))));
    if (learned) return { item: learned, score: 1, how: 'learned', confirm: false };
  }
  const code = codeKey(line.barcode);
  if (/^(shop)?\d{6,}$/.test(code)) {
    const hit = active.find((i) => codeKey(i.barcode) === code);
    if (hit) return { item: hit, score: 1, how: 'barcode', confirm: false };
  }
  const before = line.beforeId ? active.find((i) => i.id === line.beforeId) : undefined;
  if (before) return { item: before, score: 1, how: 'learned', confirm: false };
  const read = line.itemId ? active.find((i) => i.id === line.itemId) : undefined;
  const readScore = read ? Math.max(similarity(line.name, read), line.rawName ? similarity(line.rawName, read) : 0) : 0;
  // Two opinions, the reader's and the name itself: when they agree there is nothing to ask.
  if (read && readScore >= MATCH_THRESHOLD) return { item: read, score: readScore, how: 'reader', confirm: otherSize(line, read) };
  let best: ReturnType<typeof matchItem> = null;
  for (const n of [line.name, line.rawName]) {
    if (!n) continue;
    const m = matchItem(n, active);
    if (m && (!best || m.score > best.score)) best = m;
  }
  // The reader pointed at something the name does not support: a real name match wins, otherwise its pick is asked about.
  if (read && !best) return { item: read, score: readScore, how: 'reader', confirm: true };
  return best ? { item: best.item, score: best.score, how: 'fuzzy', confirm: best.score < SURE || best.clear < CLEAR || otherSize(line, best.item) } : null;
}

/** Most receipt names kept per item (newest first). */
export const MAX_RECEIPT_NAMES = 10;

/**
 * Remember that a receipt line is this item, so the next scan matches it straight away.
 * Adds the normalised name to the item (newest first, deduped, capped) and takes it off any other item.
 */
export function learnReceiptNameOps(item: Pick<Item, 'id' | 'receiptNames'>, rawName: string, items: Item[]): Op[] {
  const key = normaliseReceiptName(rawName);
  if (!key) return [];
  const ops: Op[] = [];
  const current = (items.find((i) => i.id === item.id) ?? item) as Item;
  const mine = namesOf(current).map(normaliseReceiptName);
  if (mine[0] !== key) {
    const next = [key, ...mine.filter((n) => n && n !== key)].slice(0, MAX_RECEIPT_NAMES);
    ops.push({ t: 'upsert', table: 'items', row: { id: item.id, receiptNames: next } });
  }
  for (const other of items) {
    if (other.id === item.id) continue;
    const theirs = namesOf(other);
    if (!theirs.some((n) => normaliseReceiptName(n) === key)) continue;
    const kept = theirs.filter((n) => normaliseReceiptName(n) !== key);
    ops.push({ t: 'upsert', table: 'items', row: { id: other.id, receiptNames: kept.length ? kept : '' } });
  }
  return ops;
}

/** Ops to forget one learned receipt name on an item. */
export function forgetReceiptNameOps(item: Pick<Item, 'id' | 'receiptNames'>, name: string): Op[] {
  const key = normaliseReceiptName(name);
  const names = namesOf(item as Item);
  const kept = names.filter((n) => normaliseReceiptName(n) !== key);
  if (kept.length === names.length) return [];
  return [{ t: 'upsert', table: 'items', row: { id: item.id, receiptNames: kept.length ? kept : '' } }];
}

// ---- Pack size ----

export interface PackSize {
  /** Whole pack, grams (kg converted). */
  grams?: number;
  /** Whole pack, ml (L converted). */
  ml?: number;
  /** Pieces in the pack ("x6", "6 x 30g", "10s"). */
  count?: number;
  /** One piece when the pack is a multipack ("6 x 30g" -> 30). */
  eachGrams?: number;
  eachMl?: number;
  /** The size as printed, e.g. "208G" or "6 x 30g". */
  text: string;
}

const UNIT = String.raw`(kg|kgs|g|gm|gms|gr|gram|grams|ml|l|lt|ltr|litre|liter|litres|liters)`;
const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const MULTI = new RegExp(String.raw`(\d+)\s*[x×]\s*${NUM}\s*${UNIT}(?![a-z])`, 'i');
const MULTI_AFTER = new RegExp(String.raw`${NUM}\s*${UNIT}\s*[x×]\s*(\d+)(?![\d.])`, 'i');
const SINGLE = new RegExp(String.raw`(?<![a-z\d.])${NUM}\s*${UNIT}(?![a-z])`, 'i');
const COUNT = /(?:(?<![a-z\d])[x×]\s*(\d+)(?![\d.]))|(?:(?<![a-z\d.])(\d+)\s*(?:s|pcs|pc|pk|pkt|pack|biji|sachets?|tabs?|rolls?)(?![a-z]))/i;

function toAmount(n: string, unit: string): { grams?: number; ml?: number } {
  const v = Number(n.replace(',', '.'));
  if (!Number.isFinite(v) || v <= 0) return {};
  const u = unit.toLowerCase();
  if (u.startsWith('k')) return { grams: round1(v * 1000) };
  if (u.startsWith('g')) return { grams: round1(v) };
  if (u === 'ml') return { ml: round1(v) };
  return { ml: round1(v * 1000) };
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Pack size from a receipt or item name: "MUNCHYS OATKRUNCH 208G" -> { grams: 208 },
 * "Susu 1L" -> { ml: 1000 }, "Milo 3in1 6 x 30g" -> { grams: 180, count: 6, eachGrams: 30 },
 * "Mineral water 500ml x6" -> { ml: 3000, count: 6, eachMl: 500 }, "Tissue x6" -> { count: 6 }.
 */
export function parsePackSize(name: string | undefined | null): PackSize | null {
  const s = String(name ?? '');
  let m = MULTI.exec(s);
  if (m) {
    const count = Number(m[1]);
    const each = toAmount(m[2]!, m[3]!);
    if (count > 0 && (each.grams || each.ml)) return multi(count, each, m[0]);
  }
  m = MULTI_AFTER.exec(s);
  if (m) {
    const count = Number(m[3]);
    const each = toAmount(m[1]!, m[2]!);
    if (count > 0 && (each.grams || each.ml)) return multi(count, each, m[0]);
  }
  const single = SINGLE.exec(s);
  const countM = COUNT.exec(s);
  const count = countM ? Number(countM[1] ?? countM[2]) : 0;
  if (single) {
    const amt = toAmount(single[1]!, single[2]!);
    if (amt.grams || amt.ml) {
      // "500ml x6" written apart: a multipack.
      if (count > 1 && countM && /[x×]/i.test(countM[0])) return multi(count, amt, `${single[0]} ${countM[0]}`.trim());
      return { ...amt, text: single[0].trim() };
    }
  }
  if (count > 0) return { count, text: countM![0].trim() };
  return null;
}

function multi(count: number, each: { grams?: number; ml?: number }, text: string): PackSize {
  return {
    count,
    ...(each.grams ? { grams: round1(each.grams * count), eachGrams: each.grams } : {}),
    ...(each.ml ? { ml: round1(each.ml * count), eachMl: each.ml } : {}),
    text: text.trim(),
  };
}

/**
 * Net weight / volume of one unit to suggest for item.packG (g or ml) from a receipt name.
 * Undefined when the item already has a packG or no size is printed.
 */
export function packGSuggestion(item: Pick<Item, 'packG' | 'name'>, name?: string): number | undefined {
  if ((item.packG ?? 0) > 0) return undefined;
  const p = parsePackSize(name ?? item.name) ?? (name ? parsePackSize(item.name) : null);
  const v = p?.grams ?? p?.ml;
  return v && v > 0 ? v : undefined;
}

// ---- Discounts ----

/** A discount that belongs to the whole bill (voucher, member points), spread over every line. */
const BILL_DISCOUNT = /\b(bill|total|sub ?total|voucher|coupon|member(ship)?|points?|redeem(ed|ption)?|rebate|cashback|staff)\b/i;

export function isDiscountLine(l: Pick<ReceiptLine, 'total' | 'discount' | 'fee'>): boolean {
  // Rounding can go down a few sen: it stays a line of its own.
  return !l.fee && (l.discount === true || Number(l.total) < 0);
}

export interface SpreadResult {
  /** Every line that isn't a discount, with total (and unitPrice) net of its share. */
  lines: ReceiptLine[];
  /** RM of discount that couldn't be placed (0 or negative). Put it in the "other" line. */
  leftoverRM: number;
}

const toSen = (rm: number) => Math.round((Number(rm) || 0) * 100);

/**
 * Fold discount lines into the lines they belong to. A discount printed straight after an item
 * comes off that item; bill-wide ones (voucher, member, a discount at the top or after a fee) are
 * spread over the item lines by value. No line goes below zero, and the money always adds up:
 * sum(out totals) + leftoverRM === sum(in totals).
 */
export function spreadDiscounts(lines: ReceiptLine[]): SpreadResult {
  const out: { line: ReceiptLine; sen: number; fee: boolean }[] = [];
  let pool = 0; // sen still to spread (positive amount)
  for (const l of lines) {
    if (isDiscountLine(l)) {
      const off = Math.abs(toSen(l.total));
      if (!off) continue;
      const prev = out[out.length - 1];
      if (prev && !prev.fee && prev.sen > 0 && !BILL_DISCOUNT.test(l.name ?? '')) {
        const take = Math.min(prev.sen, off);
        prev.sen -= take;
        pool += off - take;
      } else {
        pool += off;
      }
      continue;
    }
    out.push({ line: l, sen: l.fee ? toSen(l.total) : Math.max(0, toSen(l.total)), fee: l.fee || isFeeLine(l.name ?? '') });
  }
  if (pool > 0) {
    const targets = out.filter((o) => !o.fee && o.sen > 0);
    const base = targets.reduce((s, o) => s + o.sen, 0);
    const spend = Math.min(pool, base);
    if (spend > 0) {
      // Largest remainder so the shares add up to the sen exactly.
      const shares = targets.map((o) => {
        const exact = (spend * o.sen) / base;
        return { o, take: Math.floor(exact), rest: exact - Math.floor(exact) };
      });
      let left = spend - shares.reduce((s, x) => s + x.take, 0);
      for (const x of [...shares].sort((a, b) => b.rest - a.rest)) {
        if (left <= 0) break;
        if (x.take < x.o.sen) {
          x.take++;
          left--;
        }
      }
      for (const x of shares) x.o.sen -= x.take;
      pool -= spend;
    }
  }
  return {
    lines: out.map(({ line, sen }) => {
      const qty = Number(line.qty) > 0 ? Number(line.qty) : 1;
      const total = sen / 100;
      const same = sen === toSen(line.total);
      return { ...line, qty, total, unitPrice: same && line.unitPrice > 0 ? line.unitPrice : Math.round((total / qty) * 100) / 100 };
    }),
    leftoverRM: pool ? -pool / 100 : 0,
  };
}

// ---- Duplicate receipts ----

/** Store names compared loosely: "LOTUS'S STORES (M) SDN BHD" and "Lotus's" are the same shop. */
export function normaliseStore(s: string | undefined | null): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\((m|malaysia)\)/g, ' ')
    .replace(/\b(sdn\.?\s*bhd\.?|berhad|bhd|stores?|supermarket|hypermarket|mart)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

/** "LOTUS'S STORES (M) SDN BHD" -> "Lotus's Stores"; a shop the household already uses keeps their name for it. */
export function tidyStore(read: string | undefined | null, known: readonly string[] = []): string {
  const s = String(read ?? '').trim();
  const mine = known.find((k) => normaliseStore(k) && normaliseStore(k) === normaliseStore(s));
  if (mine) return mine;
  const bare = s
    .replace(/\((m|malaysia|\d[\w-]*)\)/gi, ' ')
    .replace(/\b(sdn\.?\s*bhd\.?|berhad|bhd\.?)(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.-]+$/, '')
    .trim();
  if (!bare) return s;
  return /[a-z]/.test(bare) ? bare : bare.toLowerCase().replace(/(^|[\s(/&-])([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

export interface DuplicateReceipt {
  date: string;
  store: string;
  totalSen: number;
  receiptId?: string;
  expenseId?: string;
}

/**
 * A receipt already saved with the same shop, day and total (within 1 sen), so the user can be
 * warned before saving it twice. Checks the receipts table and receipt-sourced spends (a spend
 * with lines, or several spends from one older receipt summed). An empty store on either side
 * matches any shop. Returns the earliest match, or null.
 */
export function findDuplicateReceipt(
  tables: Pick<Tables, 'receipts' | 'expenses'>,
  q: { store?: string; date: string; totalSen: number; tz?: string },
): DuplicateReceipt | null {
  const tz = q.tz ?? 'Asia/Kuala_Lumpur';
  const want = normaliseStore(q.store);
  const sameStore = (s?: string) => {
    const n = normaliseStore(s);
    return !n || !want || n === want || n.startsWith(want) || want.startsWith(n);
  };
  const hits: DuplicateReceipt[] = [];
  for (const r of tables.receipts ?? []) {
    if (r.kind === 'statement' || r.date !== q.date || !sameStore(r.store)) continue;
    const sen = toSen(r.total);
    if (Math.abs(sen - q.totalSen) <= 1) hits.push({ date: r.date, store: r.store ?? '', totalSen: sen, receiptId: r.id });
  }
  const groups = new Map<string, DuplicateReceipt>();
  for (const e of tables.expenses ?? []) {
    if ((e.source !== 'receipt' && e.source !== 'statement') || !Number.isFinite(e.ts)) continue;
    const date = dayKey(e.ts, tz);
    if (date !== q.date || !sameStore(e.merchant)) continue;
    const key = e.receiptId || e.id;
    const g = groups.get(key);
    if (g) g.totalSen += e.amountSen || 0;
    else groups.set(key, { date, store: e.merchant ?? '', totalSen: e.amountSen || 0, expenseId: e.id, ...(e.receiptId ? { receiptId: e.receiptId } : {}) });
  }
  for (const g of groups.values()) {
    if (Math.abs(g.totalSen - q.totalSen) > 1) continue;
    if (g.receiptId && hits.some((h) => h.receiptId === g.receiptId)) {
      const h = hits.find((x) => x.receiptId === g.receiptId)!;
      h.expenseId ??= g.expenseId;
      continue;
    }
    hits.push(g);
  }
  return hits[0] ?? null;
}

// ---- Shopping list ----

/**
 * Ops that tick the shopping list for items bought on this receipt: the entries for those items
 * are removed (same as buying an item from its page). Pass shopping=[] to buyItem when you use this.
 */
export function shoppingTickOps(shopping: ShoppingEntry[], itemIds: Iterable<string>, _memberId?: string): Op[] {
  const ids = new Set(itemIds);
  return shopping.filter((s) => s.itemId && ids.has(s.itemId)).map((s) => ({ t: 'delete', table: 'shopping', id: s.id }) as Op);
}

// ---- Reading the AI reply ----

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  const neg = /^\(.*\)$/.test(t) || /^-|-$/.test(t.replace(/^\(|\)$/g, '').trim()) || /-\s*rm/i.test(t);
  const cleaned = t.replace(/[^\d.,]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = Number(cleaned);
  if (!cleaned || !Number.isFinite(n)) return undefined;
  return neg ? -n : n;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

function isoDay(v: unknown): string | undefined {
  const s = str(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s); // Malaysian receipts print DD/MM/YYYY
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  }
  return undefined;
}

function hhmm(v: unknown): string | undefined {
  const m = /(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(str(v));
  if (!m) return undefined;
  let h = Number(m[1]);
  const pm = m[3]?.toLowerCase();
  if (pm === 'pm' && h < 12) h += 12;
  if (pm === 'am' && h === 12) h = 0;
  if (h > 23 || Number(m[2]) > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

/**
 * Read whatever the receipt reader returned into a ParsedReceipt, tolerating missing or stringy
 * fields ("RM 7.49", "2", "-1.00"), older replies without the new fields, and alternative keys.
 * Discount lines always come out with a negative total and discount: true.
 */
export function normaliseParsedReceipt(raw: unknown): ParsedReceipt {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r.items) ? r.items : Array.isArray(r.lines) ? r.lines : [];
  const items: ReceiptLine[] = [];
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const rawName = str(o.rawName ?? o.raw ?? o.printed);
    const name = str(o.name) || rawName;
    let qty = num(o.qty ?? o.quantity) ?? 1;
    if (!(qty > 0)) qty = 1;
    let total = num(o.total ?? o.amount ?? o.lineTotal);
    let unitPrice = num(o.unitPrice ?? o.price);
    if (total === undefined && unitPrice !== undefined) total = unitPrice * qty;
    if (total === undefined) total = 0;
    const yes = (v: unknown) => v === true || v === 'true';
    const fee = yes(o.fee);
    const discount = !fee && (yes(o.discount) || yes(o.off) || total < 0 || (unitPrice ?? 0) < 0);
    if (discount) total = -Math.abs(total || Math.abs(unitPrice ?? 0) * qty);
    if (unitPrice === undefined || (discount && unitPrice > 0)) unitPrice = total / qty;
    if (!name && !total) continue;
    const code = str(o.barcode ?? o.ean ?? o.code ?? o.articleCode).replace(/\s/g, '');
    const line: ReceiptLine = {
      name: name || (discount ? 'Discount' : 'Item'),
      qty,
      unitPrice: Math.round(unitPrice * 100) / 100,
      total: Math.round(total * 100) / 100,
    };
    const category = str(o.category ?? o.cat);
    if (category) line.category = category;
    if (rawName && rawName !== line.name) line.rawName = rawName;
    if (/^[\dA-Za-z-]{6,20}$/.test(code)) line.barcode = code;
    if (discount) line.discount = true;
    if (fee) line.fee = true;
    if (yes(o.unsure)) line.unsure = true;
    const known = num(o.item);
    if (known && Number.isInteger(known) && known > 0) line.known = known;
    const y = num(o.y);
    if (y !== undefined) line.y = y;
    items.push(line);
  }
  const out: ParsedReceipt = { items };
  const store = str(r.store ?? r.merchant);
  if (store) out.store = store;
  const date = isoDay(r.date);
  if (date) out.date = date;
  const time = hhmm(r.time) ?? (typeof r.date === 'string' && /\d[:.]\d{2}/.test(r.date.slice(8)) ? hhmm(r.date.slice(8)) : undefined);
  if (time) out.time = time;
  const total = num(r.total ?? r.grandTotal);
  if (total !== undefined) out.total = total;
  return out;
}
