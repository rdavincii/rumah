// Eating from stock: tapping "Used" on a food item can also log a meal.
// Pure helpers (plus a tiny localStorage preference); the UI commits the ops.
import { consumeItem, type Ctx } from '@/lib/actions';
import { sameCode } from '@/lib/barcode';
import { newId } from '@/lib/ops';
import { macrosForUnits, unitMacros } from '@/lib/itemNutrition';
import type { Category as ItemCategory, Item, ItemEvent, Op } from '@/lib/types';
import { FOODS, scaleNutrition, servingGrams } from './foods';
import type { FoodRef, MealType } from './model';
import { hourOf } from './time';
import type { Confidence, FoodRow, Meal } from './types';

const FOOD_CATEGORIES = new Set<ItemCategory>(['pantry', 'fresh', 'frozen', 'beverages']);

/** Things you eat or drink (not skincare, cleaning, bath...). */
export function isFoodItem(item: Pick<Item, 'category'>): boolean {
  return FOOD_CATEGORIES.has(item.category);
}

const PREF_KEY = (itemId: string) => `rumah:eatlog:${itemId}`;

/** Whether "Used" also logs a meal for this item. Default on for food items, remembered per item. */
export function eatLogPref(item: Pick<Item, 'id' | 'category'>): boolean {
  try {
    const v = globalThis.localStorage?.getItem(PREF_KEY(item.id));
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {
    /* storage blocked: fall back to default */
  }
  return isFoodItem(item);
}

export function setEatLogPref(itemId: string, on: boolean): void {
  try {
    globalThis.localStorage?.setItem(PREF_KEY(itemId), on ? '1' : '0');
  } catch {
    /* ignore */
  }
}

export const barcodeDigits = (code: string | undefined) => (code ?? '').replace(/\D/g, '');

/** Saved nutrition for an item: a foods row with its barcode, else a food whose name matches exactly. */
export function itemFood(item: Pick<Item, 'name' | 'barcode'>, foods: FoodRow[]): FoodRef | null {
  const code = barcodeDigits(item.barcode);
  const strip = (f: FoodRow): FoodRef => {
    const { id: _i, memberId: _m, barcode: _b, ...rest } = f;
    void _i;
    void _m;
    void _b;
    return { ...rest, aliases: Array.isArray(rest.aliases) ? rest.aliases : [] };
  };
  if (code) {
    const hit = foods.find((f) => sameCode(f.barcode, code));
    if (hit) return strip(hit);
  }
  const name = item.name.trim().toLowerCase();
  if (!name) return null;
  const same = (f: FoodRef) => f.name.toLowerCase() === name || (f.aliases ?? []).some((a) => String(a).toLowerCase() === name);
  const saved = foods.find((f) => same(strip(f)));
  if (saved) return strip(saved);
  return FOODS.find(same) ?? null;
}

/** A foods row (shared) that stores a barcode lookup so it is fetched only once. */
export function barcodeFoodRow(food: FoodRef, barcode: string, existing: FoodRow[]): FoodRow {
  const code = barcodeDigits(barcode);
  const prev = existing.find((f) => sameCode(f.barcode, code));
  return { ...food, aliases: food.aliases ?? [], id: prev?.id ?? `bc-${code}`, barcode: code };
}

const portionsPer = (item: Pick<Item, 'usesPerUnit'>) => (item.usesPerUnit && item.usesPerUnit > 1 ? item.usesPerUnit : 0);

/** Units used -> portions (slices, pieces...). Items without portions count whole units. */
export function portionsUsed(item: Pick<Item, 'usesPerUnit'>, units: number): number {
  const per = portionsPer(item);
  return per ? Math.round(units * per * 100) / 100 : Math.round(units * 100) / 100;
}

const GRAMS_PER: Record<string, number> = { g: 1, gram: 1, grams: 1, gm: 1, kg: 1000, ml: 1, l: 1000, litre: 1000, liter: 1000 };

export function mealTypeAtHour(h: number): MealType {
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
}

export interface MealFromUseInput {
  item: Pick<Item, 'id' | 'name' | 'unit' | 'usesPerUnit' | 'portionName' | 'barcode'> &
    Partial<Pick<Item, 'unitKcal' | 'unitProteinG' | 'unitCarbsG' | 'unitFatG' | 'imageUrl'>>;
  event: Pick<ItemEvent, 'id' | 'qty' | 'at'>;
  memberId: string;
  food: FoodRef | null;
  tz: string;
}

/** Nutrition for what was used: the item's own per-unit values first, else grams when weighed (g/ml), else 1 portion = 1 serving. */
export function stockNutrition(
  item: MealFromUseInput['item'],
  units: number,
  food: FoodRef | null,
): { kcal?: number; proteinG?: number; carbsG?: number; fatG?: number; confidence: Confidence } {
  const own = macrosForUnits(item, units);
  if (own) return { ...own, confidence: 'high' };
  if (!food) return { confidence: 'none' };
  const confidence: Confidence = barcodeDigits(item.barcode) ? 'medium' : 'low';
  const gramsEach = GRAMS_PER[item.unit.trim().toLowerCase()];
  const sg = servingGrams(food);
  if (gramsEach && !portionsPer(item) && sg) {
    return { ...scaleNutrition(food, (units * gramsEach) / sg, 'regular'), confidence };
  }
  // Per-100 g data with no idea how heavy one portion is: don't invent a number.
  if (food.serving.trim().toLowerCase() === '100 g' && !food.servingG) return { confidence: 'none' };
  return { ...scaleNutrition(food, portionsUsed(item, units), 'regular'), confidence };
}

/** The meal logged when someone eats from stock. Linked to the item and its usage event. */
export function mealFromUse({ item, event, memberId, food, tz }: MealFromUseInput): Meal {
  const ts = Date.parse(event.at) || Date.now();
  const portions = portionsUsed(item, event.qty);
  const word = portionsPer(item) ? item.portionName || 'portion' : item.unit || 'serving';
  const n = stockNutrition(item, event.qty, food);
  return {
    id: newId(),
    memberId,
    ts,
    mealType: mealTypeAtHour(hourOf(ts, tz)),
    foodName: item.name,
    servingLabel: `1 ${word}`,
    quantity: portions,
    unit: 'serving',
    portion: 'regular',
    kcal: n.kcal,
    proteinG: n.proteinG,
    carbsG: n.carbsG,
    fatG: n.fatG,
    nutritionSource: n.kcal === undefined ? 'unknown' : 'inventory',
    confidence: n.confidence,
    note: unitMacros(item) ? 'From stock. Nutrition from the item.' : food && n.kcal !== undefined ? `From stock. Nutrition from ${food.name} (${food.serving}).` : 'From stock.',
    itemId: item.id,
    eventId: event.id,
    source: 'inventory',
    ...(item.imageUrl ? { photoUrl: item.imageUrl } : {}),
  };
}

/**
 * Finds the inventory item's imageUrl for a meal (by `meal.itemId`, component `itemId`,
 * or exact item name match) so meals logged from inventory automatically show their Home photo.
 */
export function inventoryPhotoForMeal(
  meal: Pick<Meal, 'photoUrl' | 'itemId' | 'foodName' | 'components'>,
  items: readonly Pick<Item, 'id' | 'name' | 'imageUrl'>[],
): string | undefined {
  if (meal.photoUrl) return meal.photoUrl;
  if (meal.itemId) {
    const byId = items.find((i) => i.id === meal.itemId && i.imageUrl);
    if (byId?.imageUrl) return byId.imageUrl;
  }
  const compId = meal.components?.find((c) => c.itemId)?.itemId;
  if (compId) {
    const byComp = items.find((i) => i.id === compId && i.imageUrl);
    if (byComp?.imageUrl) return byComp.imageUrl;
  }
  const norm = (meal.foodName ?? '').trim().toLowerCase();
  if (!norm) return undefined;
  const byName = items.find((i) => i.imageUrl && (i.name.trim().toLowerCase() === norm || norm.includes(i.name.trim().toLowerCase())));
  return byName?.imageUrl;
}

function clean<T extends object>(row: T): { id: string } & Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (v !== undefined) out[k] = v;
  return out as { id: string } & Record<string, unknown>;
}

/** "Used" ops plus, when asked, a linked meal. One commit, so one Undo removes both. */
export function consumeWithMealOps(
  item: Item,
  ctx: Ctx,
  opts: { logMeal: boolean; memberId?: string; food: FoodRef | null; tz: string; amount?: number },
): { ops: Op[]; meal: Meal | null } {
  const ops = consumeItem(item, ctx, opts.amount);
  const ev = ops.find((o) => o.t === 'upsert' && o.table === 'events');
  if (!opts.logMeal || !opts.memberId || !ev || ev.t !== 'upsert') return { ops, meal: null };
  const row = ev.row as unknown as ItemEvent;
  const meal = mealFromUse({ item, event: row, memberId: opts.memberId, food: opts.food, tz: opts.tz });
  return { ops: [...ops, { t: 'upsert', table: 'meals', row: clean(meal) }], meal };
}

/** Fill in nutrition on a stock meal once a barcode lookup arrives. */
export function stockMealNutritionOps(meal: Meal, item: MealFromUseInput['item'], units: number, food: FoodRef): Op[] {
  const n = stockNutrition(item, units, food);
  if (n.kcal === undefined) return [];
  return [
    {
      t: 'upsert',
      table: 'meals',
      row: clean({
        id: meal.id,
        kcal: n.kcal,
        proteinG: n.proteinG,
        carbsG: n.carbsG,
        fatG: n.fatG,
        confidence: n.confidence,
        nutritionSource: 'inventory',
        note: `From stock. Nutrition from ${food.name} (${food.serving}).`,
      }),
    },
  ];
}

/** Meals logged from one usage event. */
export const mealsForEvent = (eventId: string, meals: Pick<Meal, 'id' | 'eventId'>[]) => meals.filter((m) => m.eventId === eventId);

/** Remove a "Used" entry: puts the amount back in stock and optionally deletes its meal(s). */
export function deleteUseOps(event: Pick<ItemEvent, 'id' | 'itemId' | 'qty' | 'type'>, meals: Pick<Meal, 'id' | 'eventId'>[], alsoMeal: boolean): Op[] {
  const ops: Op[] = [{ t: 'delete', table: 'events', id: event.id }];
  if (event.type === 'used' && event.qty > 0) ops.push({ t: 'inc', table: 'items', id: event.itemId, field: 'qty', delta: event.qty });
  for (const m of mealsForEvent(event.id, meals)) {
    ops.push(alsoMeal ? { t: 'delete', table: 'meals', id: m.id } : { t: 'upsert', table: 'meals', row: { id: m.id, eventId: '' } });
  }
  return ops;
}
