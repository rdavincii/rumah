import type { FoodRef, RecipeIngredient } from './model';
import { servingGrams } from './foods';
import { localPartFor, partFromFood } from './mealBuilder';

/**
 * One ingredient: `qty` of `unit` (default 'serving' = the food's own serving). Other units convert
 * through grams per portion, so 200 g of a per-100 g food counts as 2 servings.
 */
export interface RecipeLine { food: FoodRef; qty: number; unit?: string }

/** Everyday measures in grams (water-like density), used when the food's weight is known. */
const MEASURE_G: Record<string, number> = { cup: 240, tbsp: 15, tsp: 5 };

/** Display order of units in the picker. */
const ORDER = ['serving', 'piece', 'slice', 'senduk', 'cup', 'bowl', 'plate', 'glass', 'tbsp', 'tsp', 'g', 'kg', 'ml'];

/** Malay kitchen names for the measures people use at home. */
export const UNIT_LABELS: Record<string, string> = { cup: 'cawan', tbsp: 'sudu', tsp: 'sudu kecil' };
export const unitLabel = (u: string | undefined) => (u ? UNIT_LABELS[u] ?? u : 'serving');

/** Grams in one serving of the food, or null. Also reads "250 ml" (about a gram per ml). */
function gramsPerServing(food: FoodRef): number | null {
  const sg = servingGrams(food);
  if (sg) return sg;
  const ml = /(\d+(?:\.\d+)?)\s*ml\b/i.exec(food.serving);
  return ml?.[1] ? parseFloat(ml[1]) : null;
}

/**
 * Units this ingredient can be measured in -> food servings in one of that unit.
 * serving is always 1; units from the serving text ("3 pieces"); g, kg and ml when the weight is
 * known; and senduk, cawan, sudu, slice… from the local building blocks or standard measures.
 */
export function lineUnits(food: FoodRef): Record<string, number> {
  const out: Record<string, number> = { serving: 1 };
  const fp = partFromFood(food);
  const basePerServing = fp.units.serving ?? 1;
  const block = localPartFor(food.name);
  const blockG = block?.units.g ? 1 / block.units.g : null; // grams in one block base unit
  let sg = gramsPerServing(food);
  // "1 senduk" with no weight: the building block knows a senduk is about 80 g.
  if (!sg && block && blockG && fp.unit !== 'serving' && block.units[fp.unit]) sg = basePerServing * block.units[fp.unit]! * blockG;
  if (!sg && food.pieceG && fp.unit === 'piece') sg = basePerServing * food.pieceG;
  for (const [k, v] of Object.entries(fp.units)) if (k !== 'serving' && k !== 'g') out[k] = v / basePerServing;
  if (sg && sg > 0) {
    out.g = 1 / sg;
    out.kg = 1000 / sg;
    out.ml = 1 / sg;
    if (food.pieceG && !out.piece) out.piece = food.pieceG / sg;
    if (block && blockG) for (const [k, v] of Object.entries(block.units)) if (k !== 'g' && !(k in out)) out[k] = (v * blockG) / sg;
    for (const [k, g] of Object.entries(MEASURE_G)) if (!(k in out)) out[k] = g / sg;
  }
  const keys = [...ORDER.filter((k) => k in out), ...Object.keys(out).filter((k) => !ORDER.includes(k))];
  return Object.fromEntries(keys.map((k) => [k, out[k]!]));
}

/** How many food servings the line is. */
export function lineServings(line: RecipeLine, units?: Record<string, number>): number {
  const u = line.unit ?? 'serving';
  if (u === 'serving') return line.qty;
  return line.qty * ((units ?? lineUnits(line.food))[u] ?? 1);
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Macros for the line's amount (kcal whole, grams to 0.1). */
export function lineMacros(line: RecipeLine, units?: Record<string, number>) {
  const n = lineServings(line, units);
  const f = line.food;
  return { kcal: Math.round(f.kcal * n), proteinG: r1(f.proteinG * n), carbsG: r1(f.carbsG * n), fatG: r1(f.fatG * n) };
}

/** Rounding for a converted amount: whole g/ml, kg to 0.01, quarters for portions. */
function niceQty(q: number, unit: string): number {
  if (!Number.isFinite(q) || q <= 0) return 1;
  if (unit === 'g' || unit === 'ml') return Math.max(1, Math.round(q));
  if (unit === 'kg') return Math.max(0.01, Math.round(q * 100) / 100);
  if (q >= 0.25) return Math.round(q * 4) / 4;
  return Math.round(q * 100) / 100;
}

/** Switch unit keeping the same amount of food (1 serving of 100 g -> 100 g -> 0.1 kg). */
export function setLineUnit(line: RecipeLine, unit: string, units = lineUnits(line.food)): RecipeLine {
  const from = line.unit ?? 'serving';
  if (unit === from || !(unit in units)) return line;
  const servings = lineServings(line, units);
  return { ...line, unit, qty: niceQty(servings / units[unit]!, unit) };
}

/** Totals for the whole pot and for one serving. */
export function sumRecipe(lines: RecipeLine[], servings: number) {
  const n = servings > 0 ? servings : 1;
  const t = lines.reduce(
    (a, line) => {
      const k = lineServings(line);
      const f = line.food;
      return { kcal: a.kcal + f.kcal * k, p: a.p + f.proteinG * k, c: a.c + f.carbsG * k, f: a.f + f.fatG * k };
    },
    { kcal: 0, p: 0, c: 0, f: 0 },
  );
  return {
    total: { kcal: Math.round(t.kcal), proteinG: r1(t.p), carbsG: r1(t.c), fatG: r1(t.f) },
    perServing: { kcal: Math.round(t.kcal / n), proteinG: r1(t.p / n), carbsG: r1(t.c / n), fatG: r1(t.f / n) },
  };
}

/** "2 cawan", "150 g", "1.5 × 1 plate". */
export function lineText(line: Pick<RecipeLine, 'qty' | 'unit'> & { food: Pick<FoodRef, 'serving'> }): string {
  const q = String(Math.round(line.qty * 100) / 100);
  const u = line.unit ?? 'serving';
  return u === 'serving' ? `${q} × ${line.food.serving}` : `${q} ${unitLabel(u)}`;
}

/** A recipe is stored as a custom food (1 serving) so the quick-log parser and macro scaling work unchanged. */
export function recipeToFood(key: string, name: string, lines: RecipeLine[], servings: number): FoodRef {
  const { perServing: s } = sumRecipe(lines, servings);
  const ingredients: RecipeIngredient[] = lines.map((line) => {
    const { food, qty } = line;
    const unit = line.unit ?? 'serving';
    const n = lineServings(line);
    const sg = gramsPerServing(food);
    return {
      name: food.name, qty, serving: food.serving,
      ...(unit !== 'serving' ? { unit, n: Math.round(n * 10000) / 10000 } : {}),
      ...(sg ? { servingG: sg } : {}),
      ...lineMacros(line),
    };
  });
  return {
    key, name: name.trim(), aliases: [], serving: '1 serving',
    kcal: s.kcal, proteinG: s.proteinG, carbsG: s.carbsG, fatG: s.fatG,
    kcalLow: Math.round(s.kcal * 0.85), kcalHigh: Math.round(s.kcal * 1.15),
    note: `Recipe: ${lines.length} ingredients, makes ${servings} serving${servings === 1 ? '' : 's'}. Estimated from ingredient macros.`,
    ingredients,
  };
}

/** A saved ingredient (totals) back to an editable line: per-serving food, same amount and unit. */
export function lineFromIngredient(i: RecipeIngredient, key: string): RecipeLine {
  const n = i.unit && i.n && i.n > 0 ? i.n : i.qty > 0 ? i.qty : 1;
  const per = (v: number) => Math.round(((Number(v) || 0) / n) * 10000) / 10000;
  const kcal = per(i.kcal);
  const food: FoodRef = {
    key, name: i.name, aliases: [], serving: i.serving || '1 serving',
    kcal, proteinG: per(i.proteinG), carbsG: per(i.carbsG), fatG: per(i.fatG), kcalLow: kcal, kcalHigh: kcal,
    ...(i.servingG ? { servingG: i.servingG } : {}),
  };
  return i.unit && i.unit !== 'serving' ? { food, qty: i.qty > 0 ? i.qty : 1, unit: i.unit } : { food, qty: n };
}
