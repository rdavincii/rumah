import { describe, expect, it } from 'vitest';
import { macrosForUnits, macrosLine, macrosPerPortion, unitMacros } from '@/lib/itemNutrition';
import { stockNutrition } from '@/lib/food/stockMeals';

const loaf = { usesPerUnit: 12, unitKcal: 1194, unitProteinG: 42, unitCarbsG: 216, unitFatG: 15.6 };

describe('item nutrition', () => {
  it('is null when nothing is filled in', () => {
    expect(unitMacros({})).toBeNull();
    expect(macrosPerPortion({ usesPerUnit: 12 })).toBeNull();
  });

  it('divides a whole loaf by its slices', () => {
    expect(macrosPerPortion(loaf)).toEqual({ kcal: 99.5, proteinG: 3.5, carbsG: 18, fatG: 1.3 });
  });

  it('scales by the amount used, in units', () => {
    expect(macrosForUnits(loaf, 2 / 12)).toEqual({ kcal: 199, proteinG: 7, carbsG: 36, fatG: 2.6 });
    expect(macrosForUnits(loaf, 0)).toBeNull();
  });

  it('counts the whole unit when the item is not split', () => {
    expect(macrosPerPortion({ unitKcal: 150 })).toEqual({ kcal: 150, proteinG: undefined, carbsG: undefined, fatG: undefined });
  });

  it('ignores blanks and junk from the sheet', () => {
    expect(unitMacros({ unitKcal: '' as unknown as number, unitFatG: -1 })).toBeNull();
  });

  it('formats a short line, skipping blanks', () => {
    expect(macrosLine(macrosPerPortion(loaf))).toBe('99.5 kcal · P 3.5 g · C 18 g · F 1.3 g');
    expect(macrosLine({ kcal: 80 })).toBe('80 kcal');
    expect(macrosLine(null)).toBe('');
  });

  it('feeds the meal logged from a Used tap, ahead of any food match', () => {
    const item = { id: 'b', name: 'Roti', unit: 'loaf', portionName: 'slice', barcode: '', ...loaf };
    expect(stockNutrition(item, 1 / 12, null)).toEqual({ kcal: 99.5, proteinG: 3.5, carbsG: 18, fatG: 1.3, confidence: 'high' });
  });
});
