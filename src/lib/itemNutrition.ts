// Nutrition an item carries itself, entered per whole unit (1 loaf = 1194 kcal), and what one
// "Used" is worth after dividing by the portions in a unit. Pure; see tests/itemNutrition.test.ts.
import type { Item } from './types';

export interface Macros {
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
}

type NutritionItem = Pick<Item, 'usesPerUnit' | 'unitKcal' | 'unitProteinG' | 'unitCarbsG' | 'unitFatG'>;

const num = (v: unknown): number | undefined => {
  if (v === '' || v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Nutrition for one whole unit, or null when none of it is filled in. */
export function unitMacros(item: NutritionItem): Macros | null {
  const m: Macros = { kcal: num(item.unitKcal), proteinG: num(item.unitProteinG), carbsG: num(item.unitCarbsG), fatG: num(item.unitFatG) };
  return Object.values(m).some((v) => v !== undefined) ? m : null;
}

/** Nutrition in `units` of the item (fractions allowed: 1/12 loaf = 1 slice), rounded to 0.1. */
export function macrosForUnits(item: NutritionItem, units: number): Macros | null {
  const m = unitMacros(item);
  if (!m || !(units > 0)) return null;
  const scale = (v?: number) => (v === undefined ? undefined : r1(v * units));
  return { kcal: scale(m.kcal), proteinG: scale(m.proteinG), carbsG: scale(m.carbsG), fatG: scale(m.fatG) };
}

/** What one portion is worth (1 slice of a 12-slice loaf), or one whole unit if it isn't split. */
export function macrosPerPortion(item: NutritionItem): Macros | null {
  const per = item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 1;
  return macrosForUnits(item, 1 / per);
}

/** "99.5 kcal · P 3.4 g · C 18 g · F 1.2 g", skipping blanks. */
export function macrosLine(m: Macros | null, energy: 'kcal' | 'kj' = 'kcal'): string {
  if (!m) return '';
  const parts: string[] = [];
  if (m.kcal !== undefined) parts.push(energy === 'kj' ? `${Math.round(m.kcal * 4.184)} kJ` : `${m.kcal} kcal`);
  if (m.proteinG !== undefined) parts.push(`P ${m.proteinG} g`);
  if (m.carbsG !== undefined) parts.push(`C ${m.carbsG} g`);
  if (m.fatG !== undefined) parts.push(`F ${m.fatG} g`);
  return parts.join(' · ');
}

/* ── AI suggestion: prompt in, checked numbers out (pure) ──────────────────── */

export type SuggestConfidence = 'high' | 'medium' | 'low';

export interface NutritionSuggestion {
  kcal: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  /** What the numbers are for, e.g. "Gardenia Original Classic 600 g loaf, label values". */
  basis: string;
  confidence: SuggestConfidence;
  /** kcal is more than 25% away from 4P + 4C + 9F. */
  mismatch: boolean;
  /** Net weight or volume of one whole unit (g or ml), when known. */
  packG?: number;
  /** Label serving size (g or ml), when known. */
  servingG?: number;
}

/** Highest believable amount in one whole unit as sold (a 5 kg bag of rice is about 18,000 kcal). */
const LIMITS = { kcal: 20000, proteinG: 2000, carbsG: 5000, fatG: 2200 } as const;

export interface SuggestInput {
  name: string;
  brand?: string;
  unit?: string;
  portions?: number;
  portionName?: string;
  /** Sizes the user already entered (g or ml). */
  packG?: number;
  servingG?: number;
  /** Label values already known for this barcode (Open Food Facts), passed on so the AI scales them. */
  label?: { name: string; serving: string; kcal: number; proteinG: number; carbsG: number; fatG: number };
}

export const SUGGEST_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kcal: { type: 'NUMBER' },
    protein_g: { type: 'NUMBER' },
    carbs_g: { type: 'NUMBER' },
    fat_g: { type: 'NUMBER' },
    pack_g: { type: 'NUMBER' },
    serving_g: { type: 'NUMBER' },
    basis: { type: 'STRING' },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
  },
  required: ['kcal', 'protein_g', 'carbs_g', 'fat_g', 'basis', 'confidence'],
};

const clip = (s: string | undefined, n: number) => (s ?? '').replace(/["\n\r]/g, ' ').trim().slice(0, n);

export function suggestPrompt(i: SuggestInput): string {
  const unit = clip(i.unit, 30) || 'piece';
  const product = [clip(i.brand, 60), clip(i.name, 80)].filter(Boolean).join(' ');
  const lines = [
    `Grocery item bought in Malaysia: "${product}". It is bought by the ${unit}.`,
    i.portions && i.portions > 1 ? `One ${unit} is used as ${i.portions} ${clip(i.portionName, 30) || 'portions'}.` : '',
    i.packG ? `One ${unit} is ${i.packG} g (or ml).` : '',
    i.servingG ? `One label serving is ${i.servingG} g (or ml).` : '',
    i.label
      ? `Open Food Facts label for its barcode ("${clip(i.label.name, 80)}"), per ${clip(i.label.serving, 40)}: ${i.label.kcal} kcal, protein ${i.label.proteinG} g, carbs ${i.label.carbsG} g, fat ${i.label.fatG} g. Scale these to the whole ${unit} using its pack size.`
      : '',
    `Give the nutrition for ONE WHOLE ${unit} as sold (the entire pack, not per 100 g and not per serving): kcal, protein_g, carbs_g, fat_g.`,
    'Use the real label of this exact product if you know it; otherwise a typical product of the same kind and size.',
    `basis = one short line naming the product and pack size you assumed and where the values come from, like "Gardenia Original Classic 600 g loaf, label values".`,
    'confidence = high if you know this exact product label, medium for a typical similar product, low if guessing.',
    'Keep kcal consistent with the macros (4 kcal per g of protein and carbs, 9 per g of fat).',
    `pack_g = net weight or volume of one whole ${unit} in g (or ml); serving_g = the label serving size in g (or ml). These let the app show the values per 100 g or per serving.`,
  ];
  return lines.filter(Boolean).join(' ');
}

function toData(input: unknown): unknown {
  if (typeof input !== 'string') return input;
  try {
    return JSON.parse(input.replace(/^\s*```(?:json)?|```\s*$/g, '').trim());
  } catch {
    return undefined;
  }
}

/** A finite, non-negative number (numeric strings allowed), else undefined. */
function readNum(v: unknown): number | undefined {
  if (typeof v === 'string' && !/\d/.test(v)) return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/[^\d.-]/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Model reply -> checked suggestion, or null when there's no usable calorie figure. Never throws. */
export function parseNutritionSuggestion(input: unknown): NutritionSuggestion | null {
  const o = toData(input) as Record<string, unknown> | undefined;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  let kcal = readNum(o.kcal);
  if (kcal === undefined || kcal <= 0) return null;
  let clamped = false;
  const cap = (v: number | undefined, max: number) => {
    if (v === undefined || v <= max) return v;
    clamped = true;
    return max;
  };
  kcal = cap(kcal, LIMITS.kcal)!;
  const p = cap(readNum(o.protein_g ?? o.proteinG), LIMITS.proteinG);
  const c = cap(readNum(o.carbs_g ?? o.carbsG), LIMITS.carbsG);
  const f = cap(readNum(o.fat_g ?? o.fatG), LIMITS.fatG);
  const complete = p !== undefined && c !== undefined && f !== undefined;
  const fromMacros = complete ? 4 * p + 4 * c + 9 * f : 0;
  const mismatch = complete && Math.abs(fromMacros - kcal) / kcal > 0.25;
  const said = o.confidence === 'high' || o.confidence === 'medium' || o.confidence === 'low' ? o.confidence : 'medium';
  const r = (v?: number) => (v === undefined ? undefined : r1(v));
  return {
    kcal: Math.round(kcal),
    proteinG: r(p),
    carbsG: r(c),
    fatG: r(f),
    basis: typeof o.basis === 'string' ? o.basis.trim().slice(0, 120) : '',
    confidence: mismatch || clamped || !complete ? 'low' : said,
    mismatch,
    ...sizes(readNum(o.pack_g ?? o.packG), readNum(o.serving_g ?? o.servingG)),
  };
}

/** Believable pack and serving sizes (g or ml) from a reply; a serving can't be bigger than the pack. */
function sizes(pack: number | undefined, serving: number | undefined): { packG?: number; servingG?: number } {
  const p = pack !== undefined && pack >= 1 && pack <= 20000 ? Math.round(pack) : undefined;
  const s = serving !== undefined && serving >= 1 && serving <= 2000 && (p === undefined || serving <= p) ? r1(serving) : undefined;
  return { ...(p !== undefined && { packG: p }), ...(s !== undefined && { servingG: s }) };
}

/* ── Entry basis: per serving, per whole unit or per 100 g (pure) ────────────────────────── */

/** What the nutrition numbers on screen are for. Saved values are always per whole unit. */
export type NutritionBasis = 'serving' | 'unit' | '100g';
export const NUTRITION_BASES: NutritionBasis[] = ['serving', 'unit', '100g'];

export function isNutritionBasis(v: unknown): v is NutritionBasis {
  return v === 'serving' || v === 'unit' || v === '100g';
}

export interface BasisSizes {
  /** Net weight / volume of one whole unit, g or ml. */
  packG?: number;
  /** Label serving size, g or ml. */
  servingG?: number;
  /** Portions in one unit (12 slices); a serving is one portion when the weights aren't known. */
  portions?: number;
}

const pos = (n: number | undefined) => (n !== undefined && Number.isFinite(n) && n > 0 ? n : undefined);

/**
 * How many of `basis` fit in one whole unit: 1 for the unit itself, pack ÷ 100 for 100 g, pack ÷ serving
 * (or the portion count) for a serving. undefined when the sizes needed aren't known yet.
 */
export function basisFactor(basis: NutritionBasis, s: BasisSizes): number | undefined {
  if (basis === 'unit') return 1;
  const pack = pos(s.packG);
  if (basis === '100g') return pack ? pack / 100 : undefined;
  const serving = pos(s.servingG);
  if (pack && serving) return pack / serving;
  const portions = pos(s.portions);
  return portions && portions > 1 ? portions : undefined;
}

/** Which sizes the basis still needs before numbers can be entered. */
export function basisNeeds(basis: NutritionBasis, s: BasisSizes): { pack: boolean; serving: boolean } {
  if (basisFactor(basis, s) !== undefined) return { pack: false, serving: false };
  return { pack: !pos(s.packG), serving: basis === 'serving' && !pos(s.servingG) };
}

/** Whole-unit macros shown per basis (rounded to 0.1). */
export function macrosToBasis(m: Macros, factor: number): Macros {
  const d = (v?: number) => (v === undefined ? undefined : r1(v / factor));
  return { kcal: d(m.kcal), proteinG: d(m.proteinG), carbsG: d(m.carbsG), fatG: d(m.fatG) };
}

/** One number typed per basis back to the whole unit (kept unrounded so switching bases is lossless). */
export function fromBasis(v: number | undefined, factor: number): number | undefined {
  return v === undefined ? undefined : v * factor;
}

/** Keep the on-screen (per basis) numbers when a size changes: whole-unit values scale by new ÷ old. */
export function rescaleForSizes(m: Macros, oldFactor: number | undefined, newFactor: number | undefined): Macros {
  if (!oldFactor || !newFactor || oldFactor === newFactor) return m;
  const k = newFactor / oldFactor;
  const s = (v?: number) => (v === undefined ? undefined : v * k);
  return { kcal: s(m.kcal), proteinG: s(m.proteinG), carbsG: s(m.carbsG), fatG: s(m.fatG) };
}

/** Saved basis, else the device default when it can be shown with the sizes known, else the whole unit. */
export function initialBasis(saved: unknown, fallback: NutritionBasis, s: BasisSizes, hasValues: boolean): NutritionBasis {
  if (isNutritionBasis(saved)) return saved;
  if (!hasValues) return fallback;
  return basisFactor(fallback, s) !== undefined ? fallback : 'unit';
}
