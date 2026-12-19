import { describe, expect, it } from 'vitest';
import type { FoodRef } from '@/lib/food/model';
import { lineFromIngredient, lineMacros, lineServings, lineText, lineUnits, recipeToFood, setLineUnit, sumRecipe } from '@/lib/food/recipe';

const food = (o: Partial<FoodRef>): FoodRef => ({
  key: 'x', name: 'Thing', aliases: [], serving: '1 serving', kcal: 100, proteinG: 10, carbsG: 20, fatG: 5, kcalLow: 90, kcalHigh: 110, ...o,
});

// Per 100 g: 165 kcal, 31 g protein, 0 carbs, 3.6 g fat.
const breast = food({ key: 'breast', name: 'Dada ayam', serving: '100 g', kcal: 165, proteinG: 31, carbsG: 0, fatG: 3.6 });

describe('recipe units', () => {
  it('offers g, kg, ml and kitchen measures when the weight is known', () => {
    const u = lineUnits(breast);
    expect(u.serving).toBe(1);
    expect(u.g).toBeCloseTo(0.01);
    expect(u.kg).toBeCloseTo(10);
    expect(u.ml).toBeCloseTo(0.01);
    expect(u.cup).toBeCloseTo(2.4);
    expect(u.tbsp).toBeCloseTo(0.15);
  });

  it('converts a per-100 g food by grams', () => {
    const m = lineMacros({ food: breast, qty: 200, unit: 'g' });
    expect(m).toEqual({ kcal: 330, proteinG: 62, carbsG: 0, fatG: 7.2 });
    expect(lineMacros({ food: breast, qty: 0.25, unit: 'kg' }).kcal).toBe(413);
  });

  it('keeps the same amount when the unit changes', () => {
    const g = setLineUnit({ food: breast, qty: 1.5 }, 'g');
    expect(g).toMatchObject({ qty: 150, unit: 'g' });
    const kg = setLineUnit(g, 'kg');
    expect(kg).toMatchObject({ qty: 0.15, unit: 'kg' });
    expect(lineServings(kg)).toBeCloseTo(1.5);
    expect(setLineUnit(kg, 'serving')).toMatchObject({ qty: 1.5, unit: 'serving' });
    expect(setLineUnit(kg, 'bogus')).toBe(kg);
  });

  it('uses the serving text for pieces ("3 pieces", 150 g)', () => {
    const f = food({ name: 'Kuih', serving: '3 pieces', servingG: 150, kcal: 300 });
    const u = lineUnits(f);
    expect(u.piece).toBeCloseTo(1 / 3);
    expect(lineMacros({ food: f, qty: 2, unit: 'piece' }).kcal).toBe(200);
    expect(lineMacros({ food: f, qty: 100, unit: 'g' }).kcal).toBe(200);
  });

  it('knows a senduk of rice from the building blocks', () => {
    // 1 cup (≈160 g) of cooked rice: a senduk is 80 g, so half a serving.
    const rice = food({ name: 'Nasi putih', serving: '1 cup', servingG: 160, kcal: 208, proteinG: 4.4, carbsG: 45, fatG: 0.4 });
    const u = lineUnits(rice);
    expect(u.senduk).toBeCloseTo(0.5);
    expect(lineMacros({ food: rice, qty: 3, unit: 'senduk' }).kcal).toBe(312);
  });

  it('works out the weight of a "1 senduk" food with no grams', () => {
    const rice = food({ name: 'Nasi putih', serving: '1 senduk', kcal: 104 });
    const u = lineUnits(rice);
    expect(u.g).toBeCloseTo(1 / 80);
    expect(lineMacros({ food: rice, qty: 160, unit: 'g' }).kcal).toBe(208);
  });

  it('offers only serving when nothing is known', () => {
    expect(Object.keys(lineUnits(food({ name: 'Mystery stew zz' })))).toEqual(['serving']);
  });

  it('totals mixed units and divides by servings', () => {
    const egg = food({ key: 'egg', name: 'Telur rebus zz', serving: '1 egg', kcal: 70, proteinG: 6, carbsG: 0.5, fatG: 5 });
    const r = sumRecipe([{ food: breast, qty: 300, unit: 'g' }, { food: egg, qty: 2 }], 2);
    expect(r.total.kcal).toBe(635);
    expect(r.perServing.kcal).toBe(318);
    expect(r.perServing.proteinG).toBe(52.5);
  });

  it('saves the unit and rebuilds the same line', () => {
    const r = recipeToFood('r', 'Ayam', [{ food: breast, qty: 250, unit: 'g' }], 1);
    const ing = r.ingredients![0]!;
    expect(ing).toMatchObject({ qty: 250, unit: 'g', n: 2.5, servingG: 100, kcal: 413 });
    const back = lineFromIngredient(ing, 'k');
    expect(back).toMatchObject({ qty: 250, unit: 'g' });
    expect(lineMacros(back).kcal).toBe(413);
    expect(lineMacros(setLineUnit(back, 'kg')).kcal).toBe(413);
    expect(lineText(back)).toBe('250 g');
  });

  it('reads old saved lines (multiples of the serving)', () => {
    const back = lineFromIngredient({ name: 'Egg', qty: 2, serving: '1 egg', kcal: 140, proteinG: 12, carbsG: 1, fatG: 10 }, 'k');
    expect(back.unit).toBeUndefined();
    expect(back.qty).toBe(2);
    expect(back.food.kcal).toBe(70);
    expect(lineText(back)).toBe('2 × 1 egg');
  });
});
