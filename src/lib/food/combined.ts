// Combined meals: one meal made of several foods (e.g. a scanned plate). The meal's
// totals are always the sum of its parts, so fixing one part fixes the meal.
import { newId } from '@/lib/ops';
import type { PhotoScan, ScannedFood } from './ai';
import { FOODS, scaleByUnit, servingGrams, suggestFoods } from './foods';
import type { Draft, FoodRef, MealComponent, MealType, ScanNote } from './model';
import { setSize, timesPart } from './portionSize';
import { seenKey, wasRenamed } from './scanMemory';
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
 * Numbers for one scanned food. Our own food table wins from the reader's guess, unless it counts differently:
 * "5 sticks" of satay is one serving there, not five, so numbers far apart mean the reader's are for the right amount.
 */
function scannedPart(it: ScannedFood, foods: FoodRef[]): MealComponent {
  const own: MealComponent = { name: it.name, kcal: it.kcal, proteinG: it.proteinG, carbsG: it.carbsG, fatG: it.fatG, qty: it.servings, unit: it.unit ?? 'serving', seen: it.name };
  const hit = suggestFoods(it.name, foods, 1, 0.85)[0];
  if (!hit || hit.food.source) return own;
  const per = servingGrams(hit.food);
  const table = componentFromFood(hit.food, it.grams && per ? Math.min(10, it.grams / per) : it.servings, it.name);
  const far = !!it.kcal && !!table.kcal && (table.kcal > it.kcal * 1.8 || table.kcal < it.kcal * 0.55);
  return far ? own : { ...own, ...table };
}

/** The same food as last time: its corrected name and numbers, for the amount in this photo. */
function asLastTime(fix: MealComponent, it: ScannedFood): MealComponent {
  const { itemId: _i, eventId: _e, ...part } = fix;
  void _i;
  void _e;
  const same = !!fix.qty && fix.qty > 0 && (fix.unit ?? 'serving') === (it.unit ?? 'serving');
  return { ...(same ? { ...timesPart(part, it.servings / fix.qty!), qty: it.servings } : part), seen: it.name };
}

/**
 * One reviewable meal from a photo scan. `fixes` is what the person made of the same foods on earlier
 * scans: another name or typed calories replace the reader's, a small or big helping is kept.
 */
export function scanToDraft(scan: PhotoScan, customFoods: FoodRef[], now: number, tz: string, fixes?: Map<string, MealComponent>): Draft {
  const foods = [...customFoods, ...FOODS];
  const notes: Record<string, ScanNote> = {};
  const parts: MealComponent[] = scan.items.map((it) => {
    const read = scannedPart(it, foods);
    const key = seenKey(it.name);
    const fix = fixes?.get(key);
    const renamed = !!fix && wasRenamed(fix);
    const part = fix && (renamed || fix.typed) ? asLastTime(fix, it) : fix?.size ? setSize(read, fix.size) : read;
    // Changed because of last time: what the reader said stays one tap away.
    const alts = [...(renamed ? [read] : []), ...(it.alts ?? []).map((a) => ({ ...a, qty: read.qty, unit: read.unit, seen: it.name }))].filter((a) => seenKey(a.name) !== seenKey(part.name));
    const note: ScanNote = {
      ...(it.spot ? { spot: it.spot } : {}),
      ...(it.grams ? { grams: it.grams } : {}),
      ...(alts.length ? { alts } : {}),
      ...(it.unsure && !renamed ? { unsure: true } : {}),
      ...(part !== read ? { learned: true } : {}),
    };
    if (Object.keys(note).length) notes[key] = note;
    return part;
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
    scan: notes,
    meal: {
      eaten: true, foodName: name, servingLabel: '1 meal', quantity: 1, unit: 'serving', portion: 'regular',
      ...t, nutritionSource: 'ai', confidence: t.kcal == null ? 'none' : 'low', mealType, components: parts,
      note: 'AI guess from your photo. What you fix is remembered for next time.',
    },
  };
}
