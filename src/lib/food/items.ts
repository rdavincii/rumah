// Items inside a meal (e.g. "Roti canai kahwin" = roti canai plain + roti canai telur + dhal +
// curry): local suggestions while typing an item name, and turning a single-food meal into items.
import { FOODS, suggestFoods } from './foods';
import { localPartFor, partFromFood, partToComponent } from './mealBuilder';
import type { FoodRef, MealComponent } from './model';

type Nut = { kcal?: number | null; proteinG?: number | null; carbsG?: number | null; fatG?: number | null };

/**
 * Up to `limit` items for what the user typed, best first, each with a portion and calories:
 * the meal builder's own match (e.g. "nasi" -> 2 senduk), then the closest foods by name.
 */
export function itemSuggestions(query: string, customFoods: FoodRef[] = [], limit = 4): MealComponent[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const out: MealComponent[] = [];
  const seen = new Set<string>();
  const add = (c: MealComponent) => {
    const k = c.name.trim().toLowerCase();
    if (!k || seen.has(k) || out.length >= limit) return;
    seen.add(k);
    out.push(c);
  };
  const hit = localPartFor(q, customFoods);
  if (hit) add(partToComponent(hit));
  for (const { food } of suggestFoods(q, [...customFoods, ...FOODS], limit + 2, 0.45)) add(partToComponent(partFromFood(food)));
  return out;
}

/** The meal as its first item, so more items can be added next to it. */
export function mealAsItem(name: string, nut: Nut, qty = 1, unit = 'serving'): MealComponent {
  return {
    name: name.trim() || 'Food',
    kcal: nut.kcal ?? null,
    proteinG: nut.proteinG ?? null,
    carbsG: nut.carbsG ?? null,
    fatG: nut.fatG ?? null,
    qty: qty > 0 ? qty : 1,
    unit: unit || 'serving',
  };
}

export const blankItem = (): MealComponent => ({ name: '', kcal: null, proteinG: null, carbsG: null, fatG: null });
