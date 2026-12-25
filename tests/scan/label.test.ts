import { describe, expect, it } from 'vitest';
import { parseLabel } from '@/lib/food/label';

describe('reading the nutrition table of a pack', () => {
  it('uses the serving printed on the pack', () => {
    expect(parseLabel({ name: 'Cream Crackers', brand: 'Contoh', servingText: '3 biscuits', servingGrams: 30, servingKcal: 142, servingProteinG: 2.1, servingCarbsG: 20.4, servingFatG: 5.7 }, '955')).toMatchObject({
      key: 'pack-955', name: 'Cream Crackers (Contoh)', serving: '3 biscuits (30 g)', kcal: 142, proteinG: 2.1, servingG: 30,
    });
  });
  it('works the serving out from the 100 g column when only that was read', () => {
    expect(parseLabel({ servingGrams: 50, kcalPer100: 400, proteinPer100: 10, carbsPer100: 60, fatPer100: 13 }, '1')).toMatchObject({ kcal: 200, proteinG: 5, carbsG: 30, fatG: 6.5, servingG: 50 });
    expect(parseLabel({ kcalPer100: 400 }, '1')).toMatchObject({ serving: '100 g', kcal: 400 });
  });
  it('refuses kJ taken for kcal and other numbers that cannot belong together', () => {
    expect(parseLabel({ servingKcal: 594, servingProteinG: 2.1, servingCarbsG: 20.4, servingFatG: 5.7 }, '1')).toBeNull();
    expect(parseLabel({ servingKcal: 594, servingProteinG: 2.1, servingCarbsG: 20.4, servingFatG: 5.7, kcalPer100: 473, proteinPer100: 7, carbsPer100: 68, fatPer100: 19 }, '1')).toMatchObject({ kcal: 473 });
  });
  it('gives nothing without calories, whatever comes back', () => {
    for (const x of [null, 'x', {}, [], { name: 'Milo' }, { servingKcal: -4 }]) expect(parseLabel(x, '1')).toBeNull();
  });
});
