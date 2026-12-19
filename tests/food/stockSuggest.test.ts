import { describe, expect, it } from 'vitest';
import { itemComponent, kcalPerPortion } from '@/lib/food/inventoryParts';
import { localPortionGuess, portionFromUnit, saveItemNutritionOps, unitFields, withPortionMacros } from '@/lib/food/stockSuggest';
import type { Item } from '@/lib/types';

const loaf: Item = {
  id: 'bread', name: 'Bread', category: 'pantry', unit: 'loaf', qty: 1, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01',
  usesPerUnit: 12, portionName: 'slice',
};

describe('suggested nutrition for stock items', () => {
  it('turns whole-unit values into one portion', () => {
    expect(portionFromUnit({ kcal: 1194, proteinG: 41, carbsG: 216, fatG: 14.4 }, loaf)).toEqual({ kcal: 100, proteinG: 3.4, carbsG: 18, fatG: 1.2 });
    expect(portionFromUnit({ kcal: 300 }, { usesPerUnit: undefined })).toEqual({ kcal: 300, proteinG: null, carbsG: null, fatG: null });
  });
  it('saves one portion back per whole unit', () => {
    expect(unitFields({ kcal: 100, proteinG: 3.4, carbsG: null, fatG: 1.2 }, loaf)).toEqual({ unitKcal: 1200, unitProteinG: 40.8, unitFatG: 14.4 });
    expect(saveItemNutritionOps(loaf, { kcal: 100, proteinG: null, carbsG: null, fatG: null })).toEqual([
      { t: 'upsert', table: 'items', row: { id: 'bread', unitKcal: 1200 } },
    ]);
    expect(saveItemNutritionOps(loaf, { kcal: null, proteinG: 2, carbsG: null, fatG: null })).toEqual([]);
  });
  it('lets the meal item use the suggestion before it is saved', () => {
    expect(kcalPerPortion(loaf)).toBeNull();
    const it2 = withPortionMacros(loaf, { kcal: 100, proteinG: 3, carbsG: 18, fatG: 1 });
    expect(kcalPerPortion(it2)).toBe(100);
    expect(itemComponent(it2, [], 2)).toMatchObject({ kcal: 200, qty: 2, unit: 'slice', itemId: 'bread' });
  });
});

describe('local portion guess', () => {
  it('guesses one egg from the food list', () => {
    const g = localPortionGuess({ name: 'Telur ayam (eggs)', unit: 'egg' });
    expect(g?.kcal).toBeGreaterThan(40);
    expect(g?.kcal).toBeLessThan(120);
  });
  it('skips bulk units', () => {
    expect(localPortionGuess({ name: 'Beras', unit: 'kg' })).toBeNull();
  });
});