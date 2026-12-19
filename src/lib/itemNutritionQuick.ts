// Instant item-nutrition answers before (or instead of) the AI: a 30-day localStorage cache, the app's own
// food list, and Open Food Facts (barcode, or a quick name + brand search). All whole-unit (one pack as sold).
// The helpers are pure where they can be, so they are tested in tests/itemNutritionQuick.test.ts.
import { similarity, suggestFoods, servingGrams, FOODS } from '@/lib/food/foods';
import type { FoodRef } from '@/lib/food/model';
import { parseNutritionSuggestion, type SuggestConfidence, type SuggestInput } from './itemNutrition';
import type { SuggestResult } from './itemNutritionAi';

/* ── Cache ──────────────────────────────────────────────────────────────── */

export const NUTRITION_CACHE_DAYS = 30;
const CACHE_PREFIX = 'rumah.nutri.v1:';
const DAY = 86_400_000;

const norm = (s: string | undefined) =>
  (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Cache key from name + brand + unit, ignoring case, accents, punctuation and extra spaces. */
export function nutritionCacheKey(name: string, brand?: string, unit?: string): string {
  return `${CACHE_PREFIX}${norm(name)}|${norm(brand)}|${norm(unit) || 'piece'}`;
}

type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function store(s?: KV | null): KV | null {
  if (s !== undefined) return s;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readNutritionCache(i: Pick<SuggestInput, 'name' | 'brand' | 'unit'>, now = Date.now(), s?: KV | null): SuggestResult | null {
  const kv = store(s);
  if (!kv || !i.name.trim()) return null;
  const key = nutritionCacheKey(i.name, i.brand, i.unit);
  try {
    const raw = kv.getItem(key);
    if (!raw) return null;
    const o = JSON.parse(raw) as { t?: number; v?: SuggestResult };
    if (!o || typeof o.t !== 'number' || !o.v || typeof o.v.kcal !== 'number' || now - o.t > NUTRITION_CACHE_DAYS * DAY) {
      kv.removeItem(key);
      return null;
    }
    return o.v;
  } catch {
    return null;
  }
}

export function writeNutritionCache(i: Pick<SuggestInput, 'name' | 'brand' | 'unit'>, v: SuggestResult, now = Date.now(), s?: KV | null): void {
  const kv = store(s);
  if (!kv || !i.name.trim()) return;
  try {
    kv.setItem(nutritionCacheKey(i.name, i.brand, i.unit), JSON.stringify({ t: now, v }));
  } catch {
    /* storage full or blocked: skip */
  }
}

/* ── Pack size ──────────────────────────────────────────────────────────── */

/** Grams (or ml) in a pack from text like "600g", "1.5 L", "6 x 200ml", "1kg". null when none. */
export function parsePackGrams(text: string | undefined | null): number | null {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/,/g, '.');
  const unitG: Record<string, number> = { kg: 1000, g: 1, gm: 1, gram: 1, grams: 1, l: 1000, ltr: 1000, litre: 1000, liter: 1000, ml: 1 };
  const multi = /(\d+)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(kg|grams?|gm|g|ml|ltr|litre|liter|l)\b/.exec(t);
  if (multi) return Math.round(Number(multi[1]) * Number(multi[2]) * unitG[multi[3]!]!);
  const one = /(\d+(?:\.\d+)?)\s*(kg|grams?|gm|g|ml|ltr|litre|liter|l)\b/.exec(t);
  if (!one) return null;
  const g = Number(one[1]) * unitG[one[2]!]!;
  return g > 0 ? Math.round(g) : null;
}

/** Units that mean "one pack / one thing as sold", where a pack's label total applies directly. */
export function isPackUnit(unit: string | undefined): boolean {
  return /^(|pack|packs|pkt|packet|bottle|botol|can|tin|box|kotak|bag|beg|jar|tub|loaf|bar|piece|pieces|pc|pcs|each|unit|sachet|tube|pouch|carton)$/i.test(
    (unit ?? '').trim(),
  );
}

const PIECE_UNIT = /^(|piece|pieces|pc|pcs|each|serving|servings|biji|keping|unit)$/i;

/* ── Open Food Facts → whole pack ───────────────────────────────────────── */

export interface OffPack {
  code?: string;
  product_name?: string;
  brands?: string;
  quantity?: string;
  product_quantity?: number | string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
};

/** One Open Food Facts product as whole-pack nutrition (label per 100 g × pack size), or null. */
export function offPackNutrition(p: OffPack, confidence: SuggestConfidence = 'high'): SuggestResult | null {
  const kcal100 = num(p.nutriments?.['energy-kcal_100g']);
  const grams = num(p.product_quantity) || parsePackGrams(p.quantity);
  if (kcal100 === null || !grams || grams > 20_000) return null;
  const k = grams / 100;
  const name = [p.brands?.split(',')[0]?.trim(), p.product_name?.trim()].filter(Boolean).join(' ');
  const s = parseNutritionSuggestion({
    kcal: kcal100 * k,
    protein_g: (num(p.nutriments?.['proteins_100g']) ?? 0) * k,
    carbs_g: (num(p.nutriments?.['carbohydrates_100g']) ?? 0) * k,
    fat_g: (num(p.nutriments?.['fat_100g']) ?? 0) * k,
    pack_g: grams,
    serving_g: num(p.serving_quantity) ?? undefined,
    basis: `${name || 'Product'} ${p.quantity?.trim() || `${grams} g`}, Open Food Facts label`,
    confidence,
  });
  return s ? { ...s, fromLabel: true } : null;
}

/** Best search hit for this name + brand that has a pack size and label (similarity ≥ 0.7), or null. */
export function bestOffPack(products: OffPack[], name: string, brand?: string): SuggestResult | null {
  const want = [brand, name].filter(Boolean).join(' ');
  let best: { r: SuggestResult; score: number } | null = null;
  for (const p of products) {
    const full = [p.brands?.split(',')[0], p.product_name].filter(Boolean).join(' ');
    const score = Math.max(similarity(want, full), similarity(name, p.product_name ?? ''));
    if (score < 0.7 || (best && score <= best.score)) continue;
    // The pack size the user typed (e.g. "Milo 1kg") wins over a different size on the product.
    const typed = parsePackGrams(name);
    const r = offPackNutrition(typed ? { ...p, product_quantity: typed, quantity: `${typed} g` } : p, 'medium');
    if (r) best = { r, score };
  }
  return best?.r ?? null;
}

/* ── The app's own food list ────────────────────────────────────────────── */

/**
 * A rough whole-unit answer from the built-in food list (+ My foods): scaled by the pack size typed in the
 * name ("Milo 1kg"), or one piece / serving for piece-like units. null when nothing fits well.
 */
export function localNutritionGuess(
  i: Pick<SuggestInput, 'name' | 'brand' | 'unit' | 'portions'>,
  foods: FoodRef[] = [],
): SuggestResult | null {
  const name = i.name.trim();
  if (name.length < 2) return null;
  const query = name.replace(/\d+(?:[.,]\d+)?\s*(kg|g|gm|grams?|ml|l|ltr)\b/gi, '').trim() || name;
  const hit = suggestFoods(query, [...foods, ...FOODS], 1, 0.8)[0];
  if (!hit) return null;
  const f = hit.food;
  const sg = servingGrams(f);
  const pack = parsePackGrams(name) ?? parsePackGrams(i.unit);
  let k: number | null = null;
  let what = '';
  if (pack && sg) {
    k = pack / sg;
    what = `${pack} g`;
  } else if (PIECE_UNIT.test((i.unit ?? '').trim()) && !(i.portions && i.portions > 1)) {
    k = f.pieceG && sg ? f.pieceG / sg : 1;
    what = f.pieceG && sg ? `1 piece (${f.pieceG} g)` : `1 ${f.serving}`;
  }
  if (k === null || !(k > 0)) return null;
  const s = parseNutritionSuggestion({
    kcal: f.kcal * k,
    protein_g: f.proteinG * k,
    carbs_g: f.carbsG * k,
    fat_g: f.fatG * k,
    pack_g: pack ?? (sg ? sg * k : undefined),
    serving_g: sg ?? undefined,
    basis: `${f.name}, ${what}, from the app's food list`,
    confidence: hit.score >= 0.95 ? 'medium' : 'low',
  });
  return s ? { ...s, fromLabel: false } : null;
}

const RANK: Record<SuggestConfidence, number> = { low: 0, medium: 1, high: 2 };

/** True if `b` is a better quick answer to show than `a`. */
export function betterQuick(a: SuggestResult | null, b: SuggestResult | null): boolean {
  if (!b) return false;
  if (!a) return true;
  return RANK[b.confidence] > RANK[a.confidence] || (RANK[b.confidence] === RANK[a.confidence] && b.fromLabel && !a.fromLabel);
}

/* ── Network (Open Food Facts, 3 s each) ────────────────────────────────── */

const OFF = 'https://world.openfoodfacts.org';
const PACK_FIELDS = 'code,product_name,brands,quantity,product_quantity,serving_size,serving_quantity,nutriments';

async function getJson(url: string, ms: number, signal?: AbortSignal): Promise<unknown> {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  const timer = setTimeout(stop, ms);
  signal?.addEventListener('abort', stop);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Open Food Facts returned ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** Open Food Facts product for a barcode (with pack size), or null. Never throws. */
export async function fetchOffPack(barcode: string, signal?: AbortSignal, ms = 3000): Promise<OffPack | null> {
  const digits = barcode.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  try {
    const d = (await getJson(`${OFF}/api/v2/product/${digits}.json?fields=${PACK_FIELDS}`, ms, signal)) as { status?: number; product?: OffPack };
    return d.status === 1 && d.product ? { code: digits, ...d.product } : null;
  } catch {
    return null;
  }
}

/** Quick Open Food Facts search by brand + name; the best whole-pack match, or null. Never throws. */
export async function searchOffPack(name: string, brand?: string, signal?: AbortSignal, ms = 3000): Promise<SuggestResult | null> {
  const q = [brand, name].filter(Boolean).join(' ').trim();
  if (q.length < 3) return null;
  try {
    const url = `${OFF}/cgi/search.pl?search_simple=1&action=process&json=1&page_size=10&fields=${PACK_FIELDS}&search_terms=${encodeURIComponent(q)}`;
    const d = (await getJson(url, ms, signal)) as { products?: OffPack[] };
    return bestOffPack(d.products ?? [], name, brand);
  } catch {
    return null;
  }
}
