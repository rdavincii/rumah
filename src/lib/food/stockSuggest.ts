// Suggested nutrition for an inventory food that has none ("– kcal"). Suggestions arrive per whole
// unit (a 600 g loaf); the Log from stock sheet shows and edits them per portion (a slice), and
// they are saved back onto the item per whole unit only when the person keeps them or logs.
// Pure; see tests/food/stockSuggest.test.ts.
import type { Item, Op } from '@/lib/types';
import { itemComponent, portionWord, portionsPerUnit } from './inventoryParts';
import { itemSuggestions } from './items';
import type { FoodRef } from './model';
import type { FoodRow } from './types';

export interface PortionMacros {
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

type UnitIn = { kcal?: number | null; proteinG?: number | null; carbsG?: number | null; fatG?: number | null };

const r1 = (n: number) => Math.round(n * 10) / 10;
const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v >= 0;

/** Whole-unit values (from suggestItemNutrition) to one portion: kcal whole, grams to 0.1. */
export function portionFromUnit(m: UnitIn, item: Pick<Item, 'usesPerUnit'>): PortionMacros {
  const per = portionsPerUnit(item);
  const g = (v: number | null | undefined) => (ok(v) ? r1(v / per) : null);
  return { kcal: ok(m.kcal) ? Math.round(m.kcal / per) : null, proteinG: g(m.proteinG), carbsG: g(m.carbsG), fatG: g(m.fatG) };
}

/** The item fields for one portion's values, per whole unit (portion x portions in a unit). */
export function unitFields(m: PortionMacros, item: Pick<Item, 'usesPerUnit'>): Pick<Item, 'unitKcal' | 'unitProteinG' | 'unitCarbsG' | 'unitFatG'> {
  const per = portionsPerUnit(item);
  const x = (v: number | null) => (ok(v) ? r1(v * per) : undefined);
  const out: Pick<Item, 'unitKcal' | 'unitProteinG' | 'unitCarbsG' | 'unitFatG'> = {};
  if (ok(m.kcal)) out.unitKcal = Math.round(m.kcal * per);
  const p = x(m.proteinG);
  const c = x(m.carbsG);
  const f = x(m.fatG);
  if (p !== undefined) out.unitProteinG = p;
  if (c !== undefined) out.unitCarbsG = c;
  if (f !== undefined) out.unitFatG = f;
  return out;
}

/** The item as if it carried these values: feed it to itemComponent / kcalPerPortion. */
export const withPortionMacros = (item: Item, m: PortionMacros): Item => ({ ...item, ...unitFields(m, item) });

/** Save one portion's values onto the item (per whole unit). Empty when there is nothing to save. */
export function saveItemNutritionOps(item: Pick<Item, 'id' | 'usesPerUnit'>, m: PortionMacros): Op[] {
  const fields = unitFields(m, item);
  if (fields.unitKcal === undefined) return [];
  return [{ t: 'upsert', table: 'items', row: { id: item.id, ...fields } }];
}

/** One portion of an inventory item as a food (for recipe ingredients). kcal 0 when unknown. */
export function itemAsFood(item: Item, foods: FoodRow[] = []): FoodRef {
  const c = itemComponent(item, foods, 1);
  const k = c.kcal ?? 0;
  return {
    key: `item-${item.id}`,
    name: item.brand?.trim() && !item.name.toLowerCase().includes(item.brand.trim().toLowerCase()) ? `${item.name} (${item.brand.trim()})` : item.name,
    aliases: [],
    serving: `1 ${c.unit ?? 'serving'}`,
    kcal: k,
    proteinG: c.proteinG ?? 0,
    carbsG: c.carbsG ?? 0,
    fatG: c.fatG ?? 0,
    kcalLow: k,
    kcalHigh: k,
  };
}

/** Bulk units: one of these isn't one portion (a kg of rice, a bottle of kicap). */
const BULK = /^(kg|kilo|g|gm|grams?|l|ltr|litres?|liters?|ml|packs?|packets?|bottles?|box(es)?|jars?|bags?|cartons?|tubs?)$/i;
const stem = (w: string) => w.trim().toLowerCase().replace(/(es|s)$/, '');

/**
 * A quick local guess for one portion when the food list has a close match (e.g. "Telur ayam
 * (eggs)" -> boiled egg, 78 kcal per egg). Only for countable portions: a slice, an egg, a tin.
 * null when the item is bought in bulk units or nothing matches.
 */
export function localPortionGuess(
  item: Pick<Item, 'name' | 'unit' | 'usesPerUnit' | 'portionName'>,
  foods: FoodRef[] = [],
): (PortionMacros & { basis: string }) | null {
  const word = portionWord(item);
  if (portionsPerUnit(item) <= 1 && BULK.test(item.unit?.trim() ?? '')) return null;
  const inner = item.name.match(/\(([^)]+)\)/)?.[1] ?? '';
  const outer = item.name.replace(/\([^)]*\)/g, ' ').replace(/\d+(?:[.,]\d+)?\s*(kg|g|gm|ml|l|ltr)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
  // Every word of the query must be in the food's name, so "Telur ayam" doesn't become "Telur dadar".
  const covers = (q: string, name: string) => {
    const have = new Set(words(name));
    return words(q).every((w) => have.has(w));
  };
  const first = outer.split(' ')[0] ?? '';
  for (const q of [...new Set([outer, inner, first])].filter((s) => s.trim().length >= 2)) {
    const c = itemSuggestions(q, foods, 4).find((s) => s.kcal != null && covers(q, s.name));
    if (!c || c.kcal == null) continue;
    const per = c.qty && c.qty > 0 && stem(c.unit ?? '') === stem(word) ? c.qty : 1;
    const g = (v: number | null | undefined) => (v == null ? null : r1(v / per));
    return {
      kcal: Math.round(c.kcal / per),
      proteinG: g(c.proteinG),
      carbsG: g(c.carbsG),
      fatG: g(c.fatG),
      basis: `like ${c.name}${per === 1 && c.qty && c.unit && stem(c.unit) !== 'serving' ? `, ${c.qty} ${c.unit}` : ''}`,
    };
  }
  return null;
}
