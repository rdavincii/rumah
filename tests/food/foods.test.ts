import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOODS, convertQty, findFood, scaleByUnit, suggestFoods, unitOptions } from '@/lib/food/foods';
import { recipeToFood, sumRecipe } from '@/lib/food/recipe';
import { foodsToRemember } from '@/lib/food/myFoods';
import { lookupBarcode, mapFdcFoods, mapOffProducts, offToFood, searchWebFoods } from '@/lib/food/webFood';
import { parseDetected, parseEstimate } from '@/lib/food/ai';
import { foodToDraft, resolveFood } from '@/lib/food/scanDrafts';
import { setKey } from '@/lib/food/keys';
import type { Draft, FoodRef } from '@/lib/food/model';

afterEach(() => {
  vi.unstubAllGlobals();
});

const f = (key: string) => FOODS.find((x) => x.key === key)!;
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe('suggestFoods', () => {
  const top = (q: string) => suggestFoods(q, FOODS, 3)[0]?.food.name.toLowerCase() ?? '';
  it('finds the right food despite typos and partial words', () => {
    expect(top('nasi lemk')).toContain('nasi lemak');
    expect(top('nasi le')).toContain('nasi lemak');
    expect(top('chiken rice')).toContain('chicken rice');
  });
  it('returns nothing for gibberish or one letter', () => {
    expect(suggestFoods('qzxv wk', FOODS)).toEqual([]);
    expect(suggestFoods('n', FOODS)).toEqual([]);
  });
});

describe('units', () => {
  const per100: FoodRef = { key: 'x', name: 'X', aliases: [], serving: '100 g', kcal: 200, proteinG: 10, carbsG: 20, fatG: 5, kcalLow: 200, kcalHigh: 200 };
  it('grams scale macros exactly', () => {
    expect(scaleByUnit(per100, 250, 'g', 'regular')).toMatchObject({ kcal: 500, proteinG: 25, carbsG: 50, fatG: 12.5 });
    expect(scaleByUnit(per100, 1, 'oz', 'regular').kcal).toBe(57);
  });
  it('pieces use the piece weight (3 eggs of 50 g)', () => {
    const egg = f('boiled-egg');
    expect(unitOptions(egg).map((u) => u.id)).toEqual(['serving', 'g', 'oz', 'piece']);
    expect(scaleByUnit(egg, 3, 'piece', 'regular').kcal).toBe(Math.round(egg.kcal * 3));
    expect(scaleByUnit(egg, 100, 'g', 'regular').kcal).toBe(Math.round(egg.kcal * 2));
  });
  it('a food with no known weight only offers its serving, and never changes the macros by unit', () => {
    const nl = f('nasi-lemak');
    expect(unitOptions(nl)).toEqual([{ id: 'serving', label: 'serving' }]);
    expect(scaleByUnit(nl, 2, 'g', 'regular').kcal).toBe(1100);
  });
  it('switching unit keeps the same amount of food', () => {
    expect(convertQty(per100, 1, 'serving', 'g')).toBe(100);
    expect(convertQty(per100, 250, 'g', 'serving')).toBe(2.5);
  });
});

describe('Malaysian food table', () => {
  it('finds buttermilk chicken rice and the dish from typos', () => {
    expect(findFood('nasi buttermilk')?.food.key).toBe('nasi-ayam-butter');
    expect(findFood('ayam butter milk')?.food.key).toBe('ayam-butter');
    expect(suggestFoods('buttermilk', FOODS, 3).map((s) => s.food.key)).toContain('ayam-butter');
    expect(suggestFoods('mee kri', FOODS, 1)[0]!.food.key).toBe('mee-kari');
  });
  it('has unique keys', () => {
    expect(new Set(FOODS.map((x) => x.key)).size).toBe(FOODS.length);
  });
  it('existing foods still win over new short aliases', () => {
    expect(findFood('milo ais')?.food.key).toBe('milo-ais');
    expect(findFood('roti canai')?.food.key).toBe('roti-canai');
  });
  it('custom foods (My foods / recipes) are found first', () => {
    const mine: FoodRef = { key: 'mine-roti', name: 'Roti canai', aliases: [], serving: '1 piece', kcal: 999, proteinG: 1, carbsG: 1, fatG: 1, kcalLow: 1, kcalHigh: 1, mine: true };
    expect(findFood('roti canai', [mine])?.food.kcal).toBe(999);
  });
});

describe('recipe maths', () => {
  const egg = { ...FOODS[0]!, key: 'egg', name: 'Egg', serving: '1 egg', kcal: 70, proteinG: 6, carbsG: 0.5, fatG: 5 };
  const bread = { ...FOODS[0]!, key: 'bread', name: 'Bread', serving: '1 slice', kcal: 80, proteinG: 3, carbsG: 15, fatG: 1 };
  it('adds ingredients by quantity and divides by servings', () => {
    const lines = [{ food: egg, qty: 2 }, { food: bread, qty: 2 }];
    const s = sumRecipe(lines, 2);
    expect(s.total).toEqual({ kcal: 300, proteinG: 18, carbsG: 31, fatG: 12 });
    expect(s.perServing.kcal).toBe(150);
    const r = recipeToFood('r1', ' Sandwich ', lines, 2);
    expect(r).toMatchObject({ name: 'Sandwich', kcal: 150, serving: '1 serving' });
    expect(r.ingredients).toHaveLength(2);
  });
  it('zero servings does not divide by zero', () => {
    expect(sumRecipe([{ food: egg, qty: 1 }], 0).perServing.kcal).toBe(70);
  });
});

describe('My foods', () => {
  const meal = (o: Partial<NonNullable<Draft['meal']>>): Draft => ({
    draftId: 'd', text: 't', item: 'i', expense: null, ts: 1, tsInferred: false, warnings: [],
    meal: { eaten: true, foodName: 'Kuih Mak Esah', servingLabel: '1 serving', quantity: 2, portion: 'regular', kcal: 800, proteinG: 20, carbsG: 100, fatG: 30, nutritionSource: 'manual', confidence: 'high', mealType: 'Lunch', ...o },
  });
  it('saves macros you typed, per one serving', () => {
    const [m] = foodsToRemember([meal({})], []);
    expect(m).toMatchObject({ name: 'Kuih Mak Esah', kcal: 400, proteinG: 10, mine: true });
  });
  it('skips foods we already know, unknown calories, uneaten, and duplicates', () => {
    expect(foodsToRemember([meal({ foodName: 'Nasi lemak' })], [])).toEqual([]);
    expect(foodsToRemember([meal({ kcal: null })], [])).toEqual([]);
    expect(foodsToRemember([meal({ eaten: false })], [])).toEqual([]);
    expect(foodsToRemember([meal({}), meal({})], [])).toHaveLength(1);
  });
});

const fdcEgg = { foods: [{ fdcId: 1, description: 'Egg, whole, raw, fresh', foodNutrients: [
  { nutrientNumber: '208', value: 143 }, { nutrientNumber: '203', value: 12.6 }, { nutrientNumber: '205', value: 0.7 }, { nutrientNumber: '204', value: 9.5 }] }] };
const offBar = { status: 1, product: { product_name: 'Milo', brands: 'Nestle', serving_size: '27 g', serving_quantity: 27, nutriments: { 'energy-kcal_100g': 400, proteins_100g: 8, carbohydrates_100g: 70, fat_100g: 10 } } };

describe('Open Food Facts mapping', () => {
  const data = { products: [
    { code: '1', product_name: 'Munchy Oat Crackers', brands: 'Munchy', nutriments: { 'energy-kcal_100g': '450', proteins_100g: 9, carbohydrates_100g: 70, fat_100g: 14 } },
    { code: '2', product_name: 'Munchy Oat Crackers', nutriments: {} },
    { code: '3', product_name: 'Totally unrelated', nutriments: { 'energy-kcal_100g': 10 } },
  ] };
  it('keeps close products with numeric kcal, per 100 g', () => {
    const r = mapOffProducts(data, 'munchy oat crackers');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kcal: 450, proteinG: 9, carbsG: 70, fatG: 14, serving: '100 g', source: 'web' });
  });
  it('survives an empty or malformed response', () => {
    expect(mapOffProducts({}, 'x')).toEqual([]);
  });
  it('scales to the pack serving when asked', () => {
    expect(offToFood(offBar.product, true)).toMatchObject({ serving: '27 g', kcal: 108, proteinG: 2.2 });
    expect(offToFood(offBar.product)).toMatchObject({ serving: '100 g', kcal: 400 });
  });
});

describe('USDA mapping', () => {
  it('reads kcal and macros per 100 g and drops non-matches', () => {
    const r = mapFdcFoods({ foods: [...fdcEgg.foods, { fdcId: 2, description: 'Cabbage', foodNutrients: [{ nutrientNumber: '208', value: 25 }] }] }, 'egg');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ name: 'Egg, whole, raw, fresh', kcal: 143, proteinG: 12.6, carbsG: 0.7, fatG: 9.5, serving: '100 g' });
  });
  it('uses the Atwater energy id when plain energy is missing, and skips foods with no energy', () => {
    const x = { fdcId: 3, description: 'Rice, white', foodNutrients: [{ nutrientId: 2047, value: 130 }] };
    expect(mapFdcFoods({ foods: [x, { fdcId: 4, description: 'Rice, brown', foodNutrients: [] }] }, 'rice')).toHaveLength(1);
  });
});

describe('searchWebFoods', () => {
  it('still returns USDA results when Open Food Facts is down', async () => {
    vi.stubGlobal('fetch', vi.fn((u: string) => (u.includes('openfoodfacts') ? Promise.reject(new Error('down')) : Promise.resolve(ok(fdcEgg)))));
    expect((await searchWebFoods('egg'))[0]!.name).toMatch(/^Egg/);
  });
  it('throws only when both are down; empty array when reachable but nothing close', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(searchWebFoods('qwerty one')).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({})));
    expect(await searchWebFoods('qwerty two')).toEqual([]);
  });
  it('uses the AI estimator only when nothing was found', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok({})));
    const est = vi.fn().mockResolvedValue({ key: 'ai-kuih', name: 'Kuih', aliases: [], serving: '1 piece', kcal: 150, proteinG: 2, carbsG: 25, fatG: 5, kcalLow: 110, kcalHigh: 190, source: 'ai' });
    expect((await searchWebFoods('kuih lapis xyz', undefined, est))[0]?.source).toBe('ai');
    expect(est).toHaveBeenCalledTimes(1);
  });
  it('sends the user key instead of DEMO_KEY', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    setKey('fdc', 'MYKEY');
    const fn = vi.fn().mockResolvedValue(ok({}));
    vi.stubGlobal('fetch', fn);
    await searchWebFoods('banana');
    expect(fn.mock.calls.some(([u]) => String(u).includes('api_key=MYKEY'))).toBe(true);
  });
});

describe('lookupBarcode', () => {
  it('finds a pack on Open Food Facts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok(offBar)));
    expect((await lookupBarcode('9556001234567'))?.kcal).toBe(108);
  });
  it('falls back to an exact USDA GTIN match, and returns null when neither has it', async () => {
    const usda = { foods: [{ fdcId: 9, description: 'GRANOLA BAR', gtinUpc: '012345678905', foodNutrients: [{ nutrientNumber: '208', value: 450 }] }] };
    vi.stubGlobal('fetch', vi.fn((u: string) => Promise.resolve(ok(u.includes('openfoodfacts') ? { status: 0 } : usda))));
    expect((await lookupBarcode('12345678905'))?.kcal).toBe(450);
    vi.stubGlobal('fetch', vi.fn((u: string) => Promise.resolve(ok(u.includes('openfoodfacts') ? { status: 0 } : { foods: [] }))));
    expect(await lookupBarcode('12345678905')).toBeNull();
  });
  it('rejects junk before any network call, and reports offline', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fn);
    await expect(lookupBarcode('12')).rejects.toThrow(/8 to 14/);
    expect(fn).not.toHaveBeenCalled();
    await expect(lookupBarcode('12345678905')).rejects.toThrow();
  });
});

describe('AI replies', () => {
  it('parseDetected cleans model output: fences, dupes, bad servings', () => {
    const t = '```json\n[{"name":"Nasi lemak","servings":1},{"name":"nasi lemak"},{"name":"Teh tarik","servings":-3},{"name":""},{"servings":2}]\n```';
    expect(parseDetected(t)).toEqual([{ name: 'Nasi lemak', servings: 1 }, { name: 'Teh tarik', servings: 1 }]);
  });
  it('parseDetected accepts the proxy object shape and never throws on garbage', () => {
    expect(parseDetected({ foods: [{ name: 'Roti canai', servings: 2 }] })).toEqual([{ name: 'Roti canai', servings: 2 }]);
    expect(parseDetected('not json')).toEqual([]);
    expect(parseDetected('{"a":1}')).toEqual([]);
    expect(parseDetected(null)).toEqual([]);
  });
  const good = { name: 'Nasi X', serving: '1 plate', servingGrams: 350, kcal: 600, proteinG: 25, carbsG: 75, fatG: 20 };
  it('parseEstimate accepts a consistent answer and labels it', () => {
    expect(parseEstimate(JSON.stringify(good), 'nasi x')).toMatchObject({ kcal: 600, source: 'ai', servingG: 350, kcalLow: 450, kcalHigh: 750 });
    expect(parseEstimate(good, 'nasi x')).toMatchObject({ kcal: 600 });
  });
  it('parseEstimate rejects made-up numbers', () => {
    expect(parseEstimate({ kcal: 600, proteinG: 1, carbsG: 1, fatG: 1 }, 'x')).toBeNull();
    expect(parseEstimate({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }, 'x')).toBeNull();
    expect(parseEstimate({ kcal: 99999, proteinG: 9999, carbsG: 9999, fatG: 9999 }, 'x')).toBeNull();
    expect(parseEstimate('nope', 'x')).toBeNull();
  });
});

describe('scan drafts', () => {
  it('foodToDraft scales by servings and flags a miss', () => {
    const food = { ...offToFood(offBar.product)!, kcal: 100, proteinG: 5, carbsG: 10, fatG: 2 };
    expect(foodToDraft('x', food, 2, Date.now(), 'Asia/Kuala_Lumpur').meal).toMatchObject({ kcal: 100, quantity: 100, unit: 'g', nutritionSource: 'web', eaten: true });
    const miss = foodToDraft('mystery', null, 1, Date.now(), 'Asia/Kuala_Lumpur');
    expect(miss.meal?.kcal).toBeNull();
    expect(miss.warnings).toHaveLength(1);
  });
  it('resolveFood uses the local table before the web', async () => {
    const fn = vi.fn();
    vi.stubGlobal('fetch', fn);
    expect((await resolveFood('nasi lemak', []))?.key).toBe('nasi-lemak');
    expect(fn).not.toHaveBeenCalled();
  });
});
