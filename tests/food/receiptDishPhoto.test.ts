import { describe, expect, it } from 'vitest';
import { macrosFromScan, mergeTyped } from '@/lib/food/fromReceipt';
import { dishPrompt } from '@/pages/money/dishPhoto';

describe('dish photo on a receipt meal card', () => {
  it('sums a meal photo into whole-photo totals', () => {
    const m = macrosFromScan({
      kind: 'meal',
      items: [
        { kcal: 520.4, proteinG: 20.04, carbsG: 70, fatG: 18 },
        { kcal: 130, proteinG: null, carbsG: 22.5, fatG: 3 },
      ],
    });
    expect(m).toEqual({ kcal: 650, proteinG: 20, carbsG: 92.5, fatG: 21 });
  });

  it('gives nothing for a non-meal photo or no calories', () => {
    expect(macrosFromScan({ kind: 'none', items: [] })).toBeNull();
    expect(macrosFromScan({ kind: 'receipt', items: [{ kcal: 100, proteinG: 1, carbsG: 1, fatG: 1 }] })).toBeNull();
    expect(macrosFromScan({ kind: 'meal', items: [{ kcal: null, proteinG: 5, carbsG: 5, fatG: 5 }] })).toBeNull();
  });

  it('keeps the numbers the person typed', () => {
    const cur = { kcal: 400, proteinG: 12, carbsG: 50, fatG: 15 };
    const photo = { kcal: 650, proteinG: 30, carbsG: 80, fatG: 22 };
    expect(mergeTyped(cur, photo, ['kcal'])).toEqual({ kcal: 400, proteinG: 30, carbsG: 80, fatG: 22 });
    expect(mergeTyped(cur, photo)).toEqual(photo);
  });

  it('uses the receipt line as the hint and asks for the whole quantity', () => {
    expect(dishPrompt('Nasi Dagang Ayam', 1)).toContain('"Nasi Dagang Ayam"');
    const p = dishPrompt('Teh tarik', 2);
    expect(p).toContain('2 of "Teh tarik"');
    expect(p).toContain('(all 2)');
  });
});
