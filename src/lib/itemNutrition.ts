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
export function macrosLine(m: Macros | null): string {
  if (!m) return '';
  const parts: string[] = [];
  if (m.kcal !== undefined) parts.push(`${m.kcal} kcal`);
  if (m.proteinG !== undefined) parts.push(`P ${m.proteinG} g`);
  if (m.carbsG !== undefined) parts.push(`C ${m.carbsG} g`);
  if (m.fatG !== undefined) parts.push(`F ${m.fatG} g`);
  return parts.join(' · ');
}
