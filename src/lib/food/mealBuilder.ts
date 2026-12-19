// Quick log meal builder (MyFitnessPal style): the typed text is the meal's title, and it
// is broken into parts ("nasi ayam madu" -> nasi 2 senduk + ayam madu 1 piece), each with
// an editable portion whose calories follow it. Local tables answer instantly while typing;
// the existing AI proxy (api.ai, free models only) refines the breakdown afterwards.
// Everything except refineWithAi is pure so it can be tested offline.
import { api, type RemoteConfig } from '@/lib/api';
import { newId } from '@/lib/ops';
import { sumComponents } from './combined';
import { FOODS, servingGrams, suggestFoods } from './foods';
import type { Draft, FoodRef, MealComponent, MealType } from './model';
import { extractPrice } from './parser';

/** Nutrition for ONE base unit of a part (null = unknown). */
export interface PerUnit {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

export interface BuilderPart {
  id: string;
  name: string;
  qty: number;
  unit: string;
  /** Units this part can be measured in -> how many base units one of them is. */
  units: Record<string, number>;
  per: PerUnit;
  source: 'local' | 'ai' | 'manual';
  foodKey?: string;
  /** Picked from inventory: the stock item (qty counts its portions). */
  itemId?: string;
}

// ---------------------------------------------------------------------------
// Units

const UNIT_WORDS: Record<string, string> = {
  senduk: 'senduk', scoop: 'senduk', scoops: 'senduk', sudip: 'senduk',
  piece: 'piece', pieces: 'piece', pc: 'piece', pcs: 'piece', ketul: 'piece', biji: 'piece', ekor: 'piece', keping: 'piece',
  slice: 'slice', slices: 'slice',
  cup: 'cup', cups: 'cup', cawan: 'cup',
  bowl: 'bowl', bowls: 'bowl', mangkuk: 'bowl',
  plate: 'plate', plates: 'plate', pinggan: 'plate',
  glass: 'glass', glasses: 'glass', gelas: 'glass',
  tbsp: 'tbsp', sudu: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  tsp: 'tsp', teaspoon: 'tsp',
  g: 'g', gram: 'g', grams: 'g', gm: 'g',
  serving: 'serving', servings: 'serving', set: 'serving', packet: 'serving', bungkus: 'serving', portion: 'serving',
  can: 'can', tin: 'can', bottle: 'bottle', botol: 'bottle', stick: 'stick', cucuk: 'stick', sticks: 'stick',
  omelette: 'piece', egg: 'piece', eggs: 'piece', medium: 'piece',
};

export function normUnit(u: string | undefined | null): string | null {
  if (!u) return null;
  return UNIT_WORDS[u.trim().toLowerCase().replace(/\.$/, '')] ?? null;
}

/** Everyday units offered when a part has no known conversions (picking one just relabels it). */
export const COMMON_UNITS = ['serving', 'piece', 'senduk', 'cup', 'bowl', 'plate', 'glass', 'slice', 'tbsp', 'tsp', 'g'];

/** One unit only and nothing to convert to: the unit is just a label. */
const labelOnly = (p: BuilderPart) => Object.keys(p.units).length <= 1;

/** Units to offer for a part: its own ones, current first. */
export function unitChoices(p: BuilderPart): string[] {
  const keys = labelOnly(p) ? [p.unit, ...COMMON_UNITS] : Object.keys(p.units);
  return [p.unit, ...keys.filter((k) => k !== p.unit)].filter((k, i, a) => a.indexOf(k) === i);
}

// ---------------------------------------------------------------------------
// Portion maths

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Totals for the amount of this part (qty of unit). */
export function partNutrition(p: BuilderPart): PerUnit {
  const amt = p.qty * (p.units[p.unit] ?? 1);
  const m = (v: number | null, round: (n: number) => number) => (v == null ? null : round(v * amt));
  return { kcal: m(p.per.kcal, Math.round), proteinG: m(p.per.proteinG, r1), carbsG: m(p.per.carbsG, r1), fatG: m(p.per.fatG, r1) };
}

export function partToComponent(p: BuilderPart): MealComponent {
  return { name: p.name.trim() || 'Food', ...partNutrition(p), qty: p.qty, unit: p.unit, ...(p.itemId ? { itemId: p.itemId } : {}) };
}

export function builderTotals(parts: BuilderPart[]): PerUnit {
  return sumComponents(parts.map(partToComponent));
}

/** Nice rounding for a converted quantity: whole grams, quarters otherwise. */
function niceQty(q: number, unit: string): number {
  if (!Number.isFinite(q) || q <= 0) return 1;
  if (unit === 'g') return Math.max(1, Math.round(q));
  if (q >= 0.25) return Math.round(q * 4) / 4;
  return Math.round(q * 100) / 100;
}

export function setPartQty(p: BuilderPart, qty: number): BuilderPart {
  return Number.isFinite(qty) && qty > 0 ? { ...p, qty } : p;
}

/** Switch unit keeping the same amount of food (2 senduk -> 160 g when 1 senduk = 80 g). */
export function setPartUnit(p: BuilderPart, unit: string): BuilderPart {
  if (unit === p.unit) return p;
  // No conversion known: relabel and keep the calories (1 serving -> 1 bowl).
  if (!(unit in p.units) && labelOnly(p) && COMMON_UNITS.includes(unit)) return { ...p, unit, units: { [unit]: p.units[p.unit] ?? 1 } };
  if (!(unit in p.units)) return p;
  const from = p.units[p.unit] ?? 1;
  const to = p.units[unit] ?? 1;
  return { ...p, unit, qty: niceQty((p.qty * from) / to, unit) };
}

/** User typed the calories for the current amount: protein, carbs and fat scale along. */
export function setPartKcal(p: BuilderPart, kcal: number | null): BuilderPart {
  const amt = p.qty * (p.units[p.unit] ?? 1);
  if (kcal == null || !Number.isFinite(kcal) || kcal < 0 || amt <= 0) return { ...p, per: { ...p.per, kcal: null }, source: 'manual' };
  const perK = kcal / amt;
  const f = p.per.kcal && p.per.kcal > 0 ? perK / p.per.kcal : null;
  const s = (v: number | null) => (v == null ? null : f == null ? v : v * f);
  return { ...p, per: { kcal: perK, proteinG: s(p.per.proteinG), carbsG: s(p.per.carbsG), fatG: s(p.per.fatG) }, source: 'manual' };
}

/** "2", "1.5", "1,5", "1/2", "½" -> number, or null. */
export function parseQty(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!t) return null;
  const frac: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75 };
  if (frac[t] != null) return frac[t]!;
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (m) return Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ---------------------------------------------------------------------------
// Local building blocks: Malaysian plate parts in the units people use.

interface Block {
  key: string;
  name: string;
  aliases: string[];
  unit: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
  /** Grams in one unit, enables g. */
  grams?: number;
  /** Other units -> how many base units. */
  alt?: Record<string, number>;
  /** Plain rice that "nasi X" splits into. */
  rice?: boolean;
}

export const BLOCKS: Block[] = [
  // Rice: 1 senduk (rice scoop) of cooked rice is about 80 g.
  { key: 'b-nasi-putih', name: 'Nasi putih', aliases: ['nasi', 'nasi putih', 'white rice', 'rice', 'plain rice', 'steamed rice'], unit: 'senduk', kcal: 104, p: 2.2, c: 22.5, f: 0.2, grams: 80, alt: { cup: 2, plate: 3 }, rice: true },
  { key: 'b-nasi-minyak', name: 'Nasi minyak', aliases: ['nasi minyak', 'ghee rice'], unit: 'senduk', kcal: 150, p: 2.4, c: 24, f: 5, grams: 80, alt: { cup: 2, plate: 3 }, rice: true },
  { key: 'b-nasi-tomato', name: 'Nasi tomato', aliases: ['nasi tomato', 'tomato rice'], unit: 'senduk', kcal: 135, p: 2.3, c: 24, f: 3.2, grams: 80, alt: { cup: 2, plate: 3 }, rice: true },
  { key: 'b-nasi-merah', name: 'Nasi merah', aliases: ['nasi merah', 'brown rice'], unit: 'senduk', kcal: 90, p: 2, c: 19, f: 0.7, grams: 80, alt: { cup: 2, plate: 3 }, rice: true },
  // Chicken
  { key: 'b-ayam', name: 'Ayam', aliases: ['ayam', 'chicken'], unit: 'piece', kcal: 230, p: 25, c: 2, f: 14, grams: 100 },
  { key: 'b-ayam-madu', name: 'Ayam madu', aliases: ['ayam madu', 'ayam masak madu', 'honey chicken', 'ayam goreng madu'], unit: 'piece', kcal: 290, p: 22, c: 16, f: 15, grams: 100 },
  { key: 'b-ayam-goreng', name: 'Ayam goreng', aliases: ['ayam goreng', 'fried chicken', 'ayam goreng tepung'], unit: 'piece', kcal: 270, p: 21, c: 11, f: 16, grams: 110 },
  { key: 'b-ayam-bakar', name: 'Ayam bakar', aliases: ['ayam bakar', 'ayam panggang', 'grilled chicken', 'roast chicken', 'ayam panggang madu'], unit: 'piece', kcal: 230, p: 26, c: 5, f: 12, grams: 110 },
  { key: 'b-ayam-kicap', name: 'Ayam masak kicap', aliases: ['ayam kicap', 'ayam masak kicap', 'soy sauce chicken'], unit: 'piece', kcal: 260, p: 22, c: 10, f: 14, grams: 110 },
  { key: 'b-ayam-berempah', name: 'Ayam goreng berempah', aliases: ['ayam berempah', 'ayam goreng berempah'], unit: 'piece', kcal: 300, p: 22, c: 9, f: 19, grams: 110 },
  { key: 'b-ayam-kunyit', name: 'Ayam goreng kunyit', aliases: ['ayam kunyit', 'ayam goreng kunyit', 'turmeric chicken'], unit: 'piece', kcal: 280, p: 22, c: 6, f: 18, grams: 110 },
  { key: 'b-ayam-kari', name: 'Kari ayam', aliases: ['kari ayam', 'ayam kari', 'curry chicken', 'chicken curry', 'ayam masak lemak'], unit: 'piece', kcal: 300, p: 23, c: 7, f: 20, grams: 150 },
  { key: 'b-ayam-rendang', name: 'Rendang ayam', aliases: ['rendang ayam', 'ayam rendang', 'chicken rendang'], unit: 'piece', kcal: 310, p: 24, c: 6, f: 21, grams: 130 },
  { key: 'b-ayam-masak-merah', name: 'Ayam masak merah', aliases: ['ayam masak merah', 'masak merah'], unit: 'piece', kcal: 280, p: 24, c: 10, f: 16, grams: 130 },
  { key: 'b-ayam-percik', name: 'Ayam percik', aliases: ['ayam percik'], unit: 'piece', kcal: 300, p: 26, c: 8, f: 19, grams: 130 },
  // Meat and fish
  { key: 'b-rendang-daging', name: 'Rendang daging', aliases: ['rendang daging', 'daging rendang', 'beef rendang', 'rendang'], unit: 'senduk', kcal: 250, p: 20, c: 6, f: 16, grams: 90 },
  { key: 'b-daging-kicap', name: 'Daging masak kicap', aliases: ['daging kicap', 'daging masak kicap'], unit: 'senduk', kcal: 220, p: 18, c: 10, f: 12, grams: 90 },
  { key: 'b-daging', name: 'Daging', aliases: ['daging', 'beef'], unit: 'senduk', kcal: 200, p: 20, c: 3, f: 12, grams: 80 },
  { key: 'b-kambing', name: 'Kambing', aliases: ['kambing', 'mutton', 'kari kambing'], unit: 'senduk', kcal: 230, p: 19, c: 4, f: 15, grams: 90 },
  { key: 'b-ikan-goreng', name: 'Ikan goreng', aliases: ['ikan goreng', 'fried fish'], unit: 'piece', kcal: 180, p: 18, c: 3, f: 11, grams: 90 },
  { key: 'b-ikan-bakar', name: 'Ikan bakar', aliases: ['ikan bakar', 'grilled fish'], unit: 'piece', kcal: 200, p: 26, c: 3, f: 9, grams: 120 },
  { key: 'b-ikan', name: 'Ikan', aliases: ['ikan', 'fish'], unit: 'piece', kcal: 160, p: 20, c: 2, f: 8, grams: 100 },
  { key: 'b-asam-pedas', name: 'Ikan asam pedas', aliases: ['asam pedas', 'ikan asam pedas'], unit: 'piece', kcal: 180, p: 20, c: 6, f: 8, grams: 150 },
  { key: 'b-udang', name: 'Udang', aliases: ['udang', 'prawns', 'prawn', 'sambal udang'], unit: 'senduk', kcal: 150, p: 16, c: 5, f: 7, grams: 80 },
  { key: 'b-sotong', name: 'Sotong', aliases: ['sotong', 'squid', 'sambal sotong'], unit: 'senduk', kcal: 150, p: 15, c: 6, f: 7, grams: 80 },
  // Eggs, tofu
  { key: 'b-telur-goreng', name: 'Telur goreng', aliases: ['telur goreng', 'telur mata', 'telur mata kerbau', 'fried egg', 'sunny side up'], unit: 'piece', kcal: 90, p: 6.3, c: 0.4, f: 7, grams: 46 },
  { key: 'b-telur-rebus', name: 'Telur rebus', aliases: ['telur rebus', 'boiled egg', 'hard boiled egg', 'telur'], unit: 'piece', kcal: 78, p: 6.3, c: 0.6, f: 5.3, grams: 50 },
  { key: 'b-telur-dadar', name: 'Telur dadar', aliases: ['telur dadar', 'omelette', 'omelet'], unit: 'piece', kcal: 190, p: 12, c: 2, f: 15, grams: 120 },
  { key: 'b-tauhu', name: 'Tauhu goreng', aliases: ['tauhu', 'tauhu goreng', 'tofu', 'fried tofu'], unit: 'piece', kcal: 55, p: 3, c: 1.3, f: 4, grams: 30 },
  { key: 'b-tempe', name: 'Tempe goreng', aliases: ['tempe', 'tempe goreng', 'tempeh'], unit: 'piece', kcal: 70, p: 4.3, c: 3.7, f: 4.3, grams: 25 },
  // Sides, gravies and condiments
  { key: 'b-sambal', name: 'Sambal', aliases: ['sambal', 'sambal tumis', 'sambal belacan', 'chilli paste'], unit: 'tbsp', kcal: 40, p: 0.5, c: 3, f: 3, grams: 15 },
  { key: 'b-kuah-kari', name: 'Kuah kari', aliases: ['kuah kari', 'kuah', 'curry gravy', 'kari', 'kuah campur'], unit: 'senduk', kcal: 70, p: 1, c: 3, f: 6, grams: 60 },
  { key: 'b-dhal', name: 'Kuah dal', aliases: ['dhal', 'dal', 'kuah dal', 'dalca'], unit: 'senduk', kcal: 60, p: 3, c: 8, f: 2, grams: 60 },
  { key: 'b-sayur', name: 'Sayur campur', aliases: ['sayur', 'sayur campur', 'sayur goreng', 'mixed vegetables', 'vegetables', 'veggies', 'kobis', 'cabbage'], unit: 'senduk', kcal: 50, p: 1.5, c: 5, f: 3, grams: 70 },
  { key: 'b-kangkung', name: 'Kangkung goreng', aliases: ['kangkung', 'kangkung goreng', 'kangkung belacan'], unit: 'senduk', kcal: 55, p: 2, c: 4, f: 3.5, grams: 70 },
  { key: 'b-timun', name: 'Timun', aliases: ['timun', 'cucumber'], unit: 'slice', kcal: 2, p: 0.1, c: 0.4, f: 0, grams: 10 },
  { key: 'b-ikan-bilis', name: 'Ikan bilis goreng', aliases: ['ikan bilis', 'ikan bilis goreng', 'anchovies'], unit: 'tbsp', kcal: 40, p: 6, c: 0, f: 1.8, grams: 10 },
  { key: 'b-kacang', name: 'Kacang goreng', aliases: ['kacang', 'kacang goreng', 'peanuts'], unit: 'tbsp', kcal: 55, p: 2.5, c: 2, f: 4.6, grams: 9 },
  { key: 'b-papadom', name: 'Papadom', aliases: ['papadom', 'papadum', 'pappadam'], unit: 'piece', kcal: 40, p: 1.5, c: 5, f: 1.5, grams: 8 },
  { key: 'b-acar', name: 'Acar', aliases: ['acar', 'pickles'], unit: 'tbsp', kcal: 25, p: 0.3, c: 4, f: 1, grams: 20 },
  { key: 'b-kentang', name: 'Kentang goreng', aliases: ['kentang goreng', 'fries', 'french fries'], unit: 'serving', kcal: 320, p: 3.4, c: 41, f: 15, grams: 115 },
  { key: 'b-roti', name: 'Roti', aliases: ['roti', 'bread', 'white bread', 'roti putih', 'roti gardenia'], unit: 'slice', kcal: 75, p: 2.6, c: 13, f: 1, grams: 30 },
  { key: 'b-air-kosong', name: 'Air kosong', aliases: ['air kosong', 'plain water', 'water', 'air suam'], unit: 'glass', kcal: 0, p: 0, c: 0, f: 0 },
];

/** Plain rice prefixes that split off ("nasi ayam madu" -> nasi + ayam madu). */
const RICE_PREFIX: [string, string][] = [
  ['nasi putih', 'b-nasi-putih'],
  ['nasi minyak', 'b-nasi-minyak'],
  ['nasi tomato', 'b-nasi-tomato'],
  ['nasi merah', 'b-nasi-merah'],
  ['white rice', 'b-nasi-putih'],
  ['nasi', 'b-nasi-putih'],
  ['rice', 'b-nasi-putih'],
];

// Words that are not foods: meal times, verbs, joiners.
const FILLER = new Set(
  'with dengan and dan n plus sama the a an some for of ate eat had makan minum drank tadi just lunch dinner breakfast supper sarapan brunch today semalam yesterday pagi petang malam tengahari i saya aku'.split(' '),
);

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, setengah: 0.5, separuh: 0.5,
};

function sentence(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

function blockPart(b: Block, name = b.name, qty = 1): BuilderPart {
  const units: Record<string, number> = { [b.unit]: 1, ...(b.alt ?? {}) };
  if (b.grams && b.unit !== 'g') units.g = 1 / b.grams;
  return {
    id: newId(), name, qty, unit: b.unit, units,
    per: { kcal: b.kcal, proteinG: b.p, carbsG: b.c, fatG: b.f },
    source: 'local', foodKey: b.key,
  };
}

/** A part from a database food. "3 pieces" servings become per-piece; g works when the weight is known. */
export function partFromFood(f: FoodRef, name = f.name, qty?: number): BuilderPart {
  const m = /^\s*(\d+(?:\.\d+)?|a|an|one)\s+([a-z]+)/i.exec(f.serving);
  const n = m ? (/^\d/.test(m[1]!) ? parseFloat(m[1]!) : 1) : 1;
  const u = (m && normUnit(m[2])) || 'serving';
  const per = n > 0 ? n : 1;
  const units: Record<string, number> = { [u]: 1 };
  if (u !== 'serving') units.serving = per;
  const sg = servingGrams(f);
  if (sg && u !== 'g') units.g = per / sg;
  return {
    id: newId(), name, qty: qty ?? (u === 'serving' ? 1 : per), unit: u, units,
    per: { kcal: f.kcal / per, proteinG: f.proteinG / per, carbsG: f.carbsG / per, fatG: f.fatG / per },
    source: 'local', foodKey: f.key,
  };
}

type Entry = { alias: string; make: (name: string, qty?: number) => BuilderPart; kind: 'custom' | 'block' | 'food'; rice?: boolean; riceDish?: boolean };

const RICE_DISH = /\b(rice|nasi)\b/i;

function buildIndex(customFoods: FoodRef[]): Map<string, Entry> {
  const idx = new Map<string, Entry>();
  const add = (alias: string, e: Omit<Entry, 'alias'>) => {
    const a = alias.trim().toLowerCase();
    if (a.length > 1 && !idx.has(a)) idx.set(a, { alias: a, ...e });
  };
  for (const f of customFoods) for (const a of [f.name, ...(f.aliases ?? [])]) add(a, { kind: 'custom', make: (n, q) => partFromFood(f, n, q) });
  for (const b of BLOCKS) for (const a of [b.name, ...b.aliases]) add(a, { kind: 'block', rice: b.rice, make: (n, q) => blockPart(b, n, q) });
  for (const f of FOODS) {
    const riceDish = RICE_DISH.test(f.name) || /\bwith rice\b/i.test(f.serving);
    for (const a of [f.name, ...f.aliases]) add(a, { kind: 'food', riceDish, make: (n, q) => partFromFood(f, n, q) });
  }
  return idx;
}

let cachedIndex: { foods: FoodRef[]; idx: Map<string, Entry>; maxWords: number } | null = null;
function indexFor(customFoods: FoodRef[]) {
  if (cachedIndex && cachedIndex.foods === customFoods) return cachedIndex;
  const idx = buildIndex(customFoods);
  let maxWords = 1;
  for (const k of idx.keys()) maxWords = Math.max(maxWords, k.split(' ').length);
  cachedIndex = { foods: customFoods, idx, maxWords };
  return cachedIndex;
}

function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^\p{L}\p{N}\s'./-]/gu, ' ').split(/\s+/).filter(Boolean);
}

/** Longest alias starting at token i. At the end of the text, a prefix (still typing) also counts. */
function matchAt(tokens: string[], i: number, idx: Map<string, Entry>, maxWords: number, allowRiceDish = true): { e: Entry; len: number; exact: boolean } | null {
  for (let len = Math.min(maxWords, tokens.length - i); len >= 1; len--) {
    const phrase = tokens.slice(i, i + len).join(' ');
    const e = idx.get(phrase);
    if (e && (allowRiceDish || !e.riceDish)) return { e, len, exact: true };
    if (i + len === tokens.length && phrase.length >= 3) {
      let best: Entry | null = null;
      for (const [k, v] of idx) {
        if (!k.startsWith(phrase) || k === phrase) continue;
        if (!allowRiceDish && v.riceDish) continue;
        if (!best || k.length < best.alias.length || (k.length === best.alias.length && v.kind === 'block' && best.kind !== 'block')) best = v;
      }
      if (best) return { e: best, len, exact: false };
    }
  }
  return null;
}

/**
 * Cover the tokens with known foods, longest names first. Unknown words after a food stick to
 * its name ("ayam madu pedas"). null when nothing matches or the text starts with an unknown
 * word ("mee kari" must not become a bowl of curry gravy).
 */
function cover(tokens: string[], idx: Map<string, Entry>, maxWords: number, allowRiceDish: boolean): BuilderPart[] | null {
  const parts: BuilderPart[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (FILLER.has(t)) {
      i++;
      continue;
    }
    const m = matchAt(tokens, i, idx, maxWords, allowRiceDish);
    if (m) {
      // Still typing: show the food it will become ("ayam ma" -> "Ayam madu").
      const part = m.e.make(sentence(m.exact ? tokens.slice(i, i + m.len).join(' ') : m.e.alias));
      parts.push(part);
      i += m.len;
    } else if (parts.length) {
      const last = parts[parts.length - 1]!;
      last.name = sentence(`${last.name} ${t}`);
      i++;
    } else return null;
  }
  return parts.length ? parts : null;
}

/** Leading "2", "2x", "2 senduk", "dua" -> qty (+ unit) and the rest. */
function leadingQty(tokens: string[]): { qty: number | null; unit: string | null; rest: string[] } {
  let i = 0;
  let qty: number | null = null;
  let unit: string | null = null;
  const t0 = tokens[0];
  if (t0) {
    const g = /^(\d+(?:\.\d+)?)(g|gm|gram)$/.exec(t0); // "100g"
    const x = /^(\d+(?:\.\d+)?)x?$/.exec(t0) ?? /^x(\d+)$/.exec(t0);
    if (g) return { qty: parseFloat(g[1]!), unit: 'g', rest: tokens.slice(1) };
    if (x) qty = parseFloat(x[1]!);
    else if (NUM_WORDS[t0] != null) qty = NUM_WORDS[t0]!;
    else if (parseQty(t0) != null && /\//.test(t0)) qty = parseQty(t0);
    if (qty != null) i = 1;
  }
  if (qty != null && tokens[i] === 'x') i++;
  if (qty != null && tokens[i] && normUnit(tokens[i])) {
    unit = normUnit(tokens[i]);
    i++;
    if (tokens[i] === 'of') i++;
  }
  // trailing "x2" / "2x"
  let rest = tokens.slice(i);
  const last = rest[rest.length - 1];
  const tail = last ? /^(?:x(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)x)$/.exec(last) : null;
  if (qty == null && tail) {
    qty = parseFloat(tail[1] ?? tail[2]!);
    rest = rest.slice(0, -1);
  }
  const ok = qty != null && qty > 0 && qty <= (unit === 'g' ? 5000 : 50);
  return { qty: ok ? qty : null, unit, rest };
}

function applyQty(p: BuilderPart, qty: number | null, unit: string | null): BuilderPart {
  if (unit && unit in p.units) return { ...p, unit, qty: qty ?? 1 };
  if (unit === 'serving' && qty != null) {
    const s = p.units.serving;
    return s ? { ...p, qty: niceQty((qty * s) / (p.units[p.unit] ?? 1), p.unit) } : { ...p, qty };
  }
  if (qty != null) {
    // "2 roti canai": two servings of the food as the table describes it.
    const s = p.units.serving;
    return s && p.unit !== 'serving' ? { ...p, qty: niceQty((qty * s) / (p.units[p.unit] ?? 1), p.unit) } : { ...p, qty };
  }
  return p;
}

/** Split text into separate foods on commas, plus, "and", "dan", "with"… */
export function splitSegments(title: string): string[] {
  return title
    .split(/\s*(?:,|;|\+|&|\/|\band\b|\bdan\b|\bwith\b|\bdengan\b|\bplus\b|\bsama\b|\btambah\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function segmentParts(seg: string, customFoods: FoodRef[]): BuilderPart[] {
  const { idx, maxWords } = indexFor(customFoods);
  const raw = tokenize(seg);
  const { qty, unit, rest } = leadingQty(raw);
  const tokens = rest.filter((t) => !FILLER.has(t));
  if (!tokens.length) return [];
  const phrase = tokens.join(' ');
  const typedName = sentence(phrase);

  // 1. One of my foods, exactly.
  const own = idx.get(phrase);
  if (own?.kind === 'custom') return [applyQty(own.make(typedName), qty, unit)];

  // 2. Plain rice with something: "nasi ayam madu" -> nasi 2 senduk + ayam madu 1 piece.
  for (const [prefix, key] of RICE_PREFIX) {
    const pw = prefix.split(' ');
    if (tokens.length <= pw.length || tokens.slice(0, pw.length).join(' ') !== prefix) continue;
    const restTokens = tokens.slice(pw.length);
    if (FILLER.has(restTokens[0]!)) restTokens.shift();
    if (!restTokens.length) break;
    const first = matchAt(restTokens, 0, idx, maxWords, false);
    if (!first || first.e.rice) break;
    const rest2 = cover(restTokens, idx, maxWords, false);
    if (!rest2) break;
    const b = BLOCKS.find((x) => x.key === key)!;
    const rice = blockPart(b, sentence(prefix), 2);
    return [rice, ...(rest2.length === 1 ? [applyQty(rest2[0]!, qty, unit)] : rest2)];
  }

  // 3. The whole thing is a known food or dish.
  const whole = idx.get(phrase);
  if (whole) return [applyQty(whole.make(typedName), qty, unit)];

  // 4. Several known foods typed together ("roti canai teh tarik").
  const covered = cover(tokens, idx, maxWords, true);
  if (covered) return covered.length === 1 ? [applyQty(covered[0]!, qty, unit)] : covered;

  // 5. A typo or close name.
  const fuzzy = suggestFoods(phrase, [...customFoods, ...FOODS], 1, 0.8)[0];
  if (fuzzy) return [applyQty(partFromFood(fuzzy.food), qty, unit)];

  // 6. Unknown: keep the name, calories to be filled by AI or by hand.
  return [manualPart(typedName, qty ?? 1, unit ?? 'serving')];
}

export function manualPart(name = '', qty = 1, unit = 'serving'): BuilderPart {
  return { id: newId(), name, qty, unit, units: { [unit]: 1 }, per: { kcal: null, proteinG: null, carbsG: null, fatG: null }, source: 'manual' };
}

/** Instant breakdown of a meal title from the local tables. Never throws. */
export function localBreakdown(title: string, customFoods: FoodRef[] = []): BuilderPart[] {
  const out: BuilderPart[] = [];
  for (const seg of splitSegments(title)) {
    out.push(...segmentParts(seg, customFoods));
    if (out.length >= 12) break;
  }
  return out.slice(0, 12);
}

/** Best local part for one food name (when the user types a part by hand), or null. */
export function localPartFor(name: string, customFoods: FoodRef[] = []): BuilderPart | null {
  const parts = segmentParts(name, customFoods);
  return parts.length === 1 && parts[0]!.per.kcal != null ? parts[0]! : null;
}

/**
 * A saved meal part as an editable portion. Calories per unit come from the part itself, so
 * changing the amount rescales them; units convert when the name is a known food.
 */
export function componentToPart(c: MealComponent, customFoods: FoodRef[] = []): BuilderPart {
  const qty = c.qty != null && c.qty > 0 ? c.qty : 1;
  const unit = c.unit || 'serving';
  const hit = c.name.trim() ? localPartFor(c.name, customFoods) : null;
  const units = hit && unit in hit.units ? hit.units : { [unit]: 1 };
  const amt = qty * (units[unit] ?? 1);
  const d = (v: number | null) => (v == null ? null : v / amt);
  return { id: newId(), name: c.name, qty, unit, units, per: { kcal: d(c.kcal), proteinG: d(c.proteinG), carbsG: d(c.carbsG), fatG: d(c.fatG) }, source: 'manual' };
}

/** Apply a portion edit (setPartQty, setPartUnit, setPartKcal) to a saved meal part. */
export function editComponent(c: MealComponent, fn: (p: BuilderPart) => BuilderPart, customFoods: FoodRef[] = []): MealComponent {
  const p = fn(componentToPart(c, customFoods));
  return { ...c, ...partNutrition(p), qty: p.qty, unit: p.unit };
}

/** Remove prices ("rm5", "2.50") from the text; returns the total in sen and the clean title. */
export function splitPrice(text: string): { title: string; priceSen: number | null } {
  let rest = text;
  let total = 0;
  for (let i = 0; i < 6; i++) {
    const hit = extractPrice(rest);
    if (!hit) break;
    total += hit.sen;
    rest = hit.rest;
  }
  return { title: rest.replace(/\s+/g, ' ').replace(/^[\s,;+&]+|[\s,;+&]+$/g, '').trim(), priceSen: total > 0 ? total : null };
}

/** Title as shown and saved: sentence case, without leading / trailing "makan", "lunch", "tadi"… */
export function mealTitle(title: string): string {
  const words = title.replace(/\s+/g, ' ').trim().split(' ');
  while (words.length > 1 && FILLER.has(words[0]!.toLowerCase())) words.shift();
  while (words.length > 1 && FILLER.has(words[words.length - 1]!.toLowerCase())) words.pop();
  return sentence(words.join(' ')).slice(0, 80);
}

// ---------------------------------------------------------------------------
// AI refinement (reuses the 'ai' action: free Gemini / Gemma / OpenRouter / Groq chain)

const BREAKDOWN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    foods: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          gramsPerUnit: { type: 'NUMBER' },
          kcalPerUnit: { type: 'NUMBER' },
          proteinPerUnit: { type: 'NUMBER' },
          carbsPerUnit: { type: 'NUMBER' },
          fatPerUnit: { type: 'NUMBER' },
        },
        required: ['name', 'qty', 'unit', 'kcalPerUnit'],
      },
    },
  },
  required: ['foods'],
};

export function breakdownPrompt(title: string): string {
  return (
    `A person in Malaysia logged a meal titled "${title.slice(0, 120)}". Break it into the separate foods on the plate, like MyFitnessPal entries. ` +
    'name = short food name in the words a Malaysian would use (e.g. "Nasi putih", "Ayam madu", "Sambal"). ' +
    'qty and unit = a typical portion in a natural unit: senduk (rice scoop, about 80 g cooked rice), piece, slice, cup, bowl, plate, glass, tbsp or g. ' +
    'Example: "nasi ayam madu" -> Nasi putih 2 senduk + Ayam madu 1 piece. A single item like "roti canai" or "teh tarik" is one food. ' +
    'For set dishes, list the parts that always come with it (e.g. nasi lemak: coconut rice, sambal, fried anchovies, peanuts, egg, cucumber). Do not add foods the title does not suggest. ' +
    'gramsPerUnit = grams in ONE unit. kcalPerUnit, proteinPerUnit, carbsPerUnit, fatPerUnit = nutrition for ONE unit (not the whole qty), realistic for Malaysian hawker or home cooking, counting oil, santan and sugar. ' +
    'Keep kcal consistent with the macros (4 kcal per g protein and carbs, 9 per g fat). At most 8 foods.'
  );
}

const toData = (input: unknown): unknown => {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input.replace(/^\s*```(?:json)?|```\s*$/g, '').trim());
  } catch {
    return undefined;
  }
};

/** Model reply -> parts. Tolerates junk; never throws. */
export function parseAiBreakdown(input: unknown): BuilderPart[] {
  const data = toData(input);
  const list = Array.isArray(data) ? data : (data as { foods?: unknown } | undefined)?.foods;
  if (!Array.isArray(list)) return [];
  const num = (v: unknown, max: number) => {
    const n = typeof v === 'string' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
  };
  const out: BuilderPart[] = [];
  for (const x of list as Record<string, unknown>[]) {
    const name = typeof x?.name === 'string' ? sentence(x.name).slice(0, 60) : '';
    if (!name) continue;
    const unit = normUnit(typeof x.unit === 'string' ? x.unit : '') ?? (typeof x.unit === 'string' && /^[a-z ]{1,12}$/i.test(x.unit.trim()) ? x.unit.trim().toLowerCase() : 'serving');
    const q = num(x.qty, unit === 'g' ? 5000 : 50);
    const kcal = num(x.kcalPerUnit, unit === 'g' ? 9 : 3000);
    let p = num(x.proteinPerUnit, 300), c = num(x.carbsPerUnit, 500), f = num(x.fatPerUnit, 300);
    if (kcal != null && kcal > 0 && p != null && c != null && f != null) {
      const fromMacros = 4 * p + 4 * c + 9 * f;
      if (fromMacros < kcal * 0.5 || fromMacros > kcal * 1.8) p = c = f = null;
    }
    const units: Record<string, number> = { [unit]: 1 };
    const gpu = num(x.gramsPerUnit, 3000);
    if (gpu && gpu > 0 && unit !== 'g') units.g = 1 / gpu;
    out.push({
      id: newId(), name, qty: q && q > 0 ? q : 1, unit, units,
      per: { kcal, proteinG: p, carbsG: c, fatG: f },
      source: 'ai',
    });
    if (out.length === 10) break;
  }
  return out;
}

/** Prefer our table's numbers for foods it knows in the same unit (more reliable than a guess). */
export function mergeWithLocal(aiParts: BuilderPart[], customFoods: FoodRef[] = []): BuilderPart[] {
  const { idx } = indexFor(customFoods);
  return aiParts.map((a) => {
    const e = idx.get(a.name.toLowerCase());
    if (!e || e.kind === 'food') return a;
    const local = e.make(a.name);
    if (!(a.unit in local.units) || local.per.kcal == null) return a;
    return { ...local, id: a.id, name: a.name, qty: a.qty, unit: a.unit };
  });
}

const aiCache = new Map<string, Promise<BuilderPart[]>>();

/** AI breakdown of a title (cached per title for the session). Rejects on AI errors. */
export function refineWithAi(cfg: RemoteConfig, title: string, customFoods: FoodRef[] = []): Promise<BuilderPart[]> {
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ');
  const hit = aiCache.get(key);
  if (hit) return hit.then((parts) => parts.map((p) => ({ ...p, id: newId() })));
  const run = api
    .ai<unknown>(cfg, { prompt: breakdownPrompt(title), schema: BREAKDOWN_SCHEMA, level: 'minimal' })
    .then((res) => mergeWithLocal(parseAiBreakdown(res), customFoods));
  aiCache.set(key, run);
  run.catch(() => aiCache.delete(key));
  return run;
}

// ---------------------------------------------------------------------------
// Saving

/** One reviewable / saveable meal draft from the builder (title = meal name). */
export function builderToDraft(
  title: string,
  parts: BuilderPart[],
  opts: { ts: number; mealType: MealType; priceSen?: number | null; usedAi?: boolean },
): Draft {
  const comps = parts.filter((p) => p.name.trim() || p.per.kcal != null).map(partToComponent);
  const t = sumComponents(comps);
  const name = mealTitle(title) || 'Meal';
  const anyAi = parts.some((p) => p.source === 'ai');
  const allKnown = comps.length > 0 && comps.every((c) => c.kcal != null);
  return {
    draftId: newId(),
    text: title,
    item: name,
    expense: opts.priceSen && opts.priceSen > 0 ? { amountSen: opts.priceSen, category: 'Food & Drinks' } : null,
    ts: opts.ts,
    tsInferred: true,
    warnings: t.kcal == null ? ['No calories yet. Enter them for each part.'] : [],
    meal: {
      eaten: true, foodName: name, servingLabel: '1 meal', quantity: 1, unit: 'serving', portion: 'regular',
      ...t,
      nutritionSource: t.kcal == null ? 'unknown' : anyAi ? 'ai' : parts.every((p) => p.source === 'manual') ? 'manual' : 'reference-estimate',
      confidence: t.kcal == null ? 'none' : anyAi ? 'low' : allKnown ? 'medium' : 'low',
      mealType: opts.mealType,
      components: comps,
      note: anyAi ? 'AI estimate per part. Fix any part and the totals update.' : 'Estimated per part from typical portions.',
    },
  };
}
