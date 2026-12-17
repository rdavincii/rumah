// Combined meals: one meal made of several foods (e.g. a scanned plate). The meal's
// totals are always the sum of its parts, so fixing one part fixes the meal.
import { newId } from '@/lib/ops';
import type { PhotoScan } from './ai';
import { FOODS, scaleByUnit, suggestFoods } from './foods';
import type { Draft, FoodRef, MealComponent, MealType } from './model';
import { hourOf } from './time';

type Macros = { kcal: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null };

/** Sum of the parts. A total is null only when no part has a value for it. */
export function sumComponents(parts: MealComponent[]): Macros {
  const add = (k: keyof Macros, round: (n: number) => number) => {
    const vals = parts.map((p) => p[k]).filter((v): v is number => typeof v === 'number');
    return vals.length ? round(vals.reduce((s, v) => s + v, 0)) : null;
  };
  return {
    kcal: add('kcal', Math.round),
    proteinG: add('proteinG', (n) => Math.round(n * 10) / 10),
    carbsG: add('carbsG', (n) => Math.round(n * 10) / 10),
    fatG: add('fatG', (n) => Math.round(n * 10) / 10),
  };
}

/** New calories for a part; protein, carbs and fat scale with it so the part stays consistent. */
export function setComponentKcal(c: MealComponent, kcal: number | null): MealComponent {
  if (kcal == null) return { ...c, kcal: null };
  const k = Math.max(0, Math.round(kcal));
  const f = c.kcal && c.kcal > 0 ? k / c.kcal : null;
  const s = (v: number | null) => (v == null || f == null ? v : Math.round(v * f * 10) / 10);
  return { ...c, kcal: k, proteinG: s(c.proteinG), carbsG: s(c.carbsG), fatG: s(c.fatG) };
}

/** A part from a known food (search pick, or a strong match in our table). */
export function componentFromFood(f: FoodRef, servings = 1, name = f.name): MealComponent {
  const n = scaleByUnit(f, servings, 'serving', 'regular');
  return { name, kcal: n.kcal ?? null, proteinG: n.proteinG ?? null, carbsG: n.carbsG ?? null, fatG: n.fatG ?? null };
}

/** Name for a combined meal from its parts, when the user hasn't typed one. */
export function nameFromComponents(parts: MealComponent[]): string {
  const names = parts.map((p) => p.name.trim()).filter(Boolean);
  if (names.length <= 1) return names[0] ?? 'Meal';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`.slice(0, 80);
}

/** Patch a draft's meal so its totals follow its parts (after the user edits them). */
export function withComponents(d: Draft, parts: MealComponent[]): Draft {
  if (!d.meal) return d;
  const t = sumComponents(parts);
  return {
    ...d,
    meal: {
      ...d.meal, components: parts, ...t, baseKey: undefined, unit: 'serving', quantity: 1, portion: 'regular',
      nutritionSource: t.kcal == null ? 'unknown' : 'manual',
      confidence: t.kcal == null ? 'none' : 'high',
      note: 'Edited by you.',
    },
  };
}

/**
 * One reviewable meal from a photo scan. Each part uses our food table when it knows the
 * food well (more reliable than a guess), otherwise the AI's own numbers.
 */
export function scanToDraft(scan: PhotoScan, customFoods: FoodRef[], now: number, tz: string): Draft {
  const parts: MealComponent[] = scan.items.map((it) => {
    const hit = suggestFoods(it.name, [...customFoods, ...FOODS], 1, 0.85)[0];
    if (hit && !hit.food.source) return componentFromFood(hit.food, it.servings, it.name);
    return { name: it.name, kcal: it.kcal, proteinG: it.proteinG, carbsG: it.carbsG, fatG: it.fatG };
  });
  const t = sumComponents(parts);
  const h = hourOf(now, tz);
  const mealType: MealType = h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
  const name = scan.mealName || nameFromComponents(parts);
  return {
    draftId: newId(),
    text: name,
    item: name,
    expense: { amountSen: scan.priceSen ?? 0, category: 'Food & Drinks', merchant: scan.merchant },
    ts: now,
    tsInferred: true,
    warnings: t.kcal == null ? ['No calories found. Enter them for each part below.'] : [],
    meal: {
      eaten: true, foodName: name, servingLabel: '1 meal', quantity: 1, unit: 'serving', portion: 'regular',
      ...t, nutritionSource: 'ai', confidence: t.kcal == null ? 'none' : 'low', mealType, components: parts,
      note: 'AI guess from your photo. Fix any part below and the totals update.',
    },
  };
}
