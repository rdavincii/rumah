import { describe, expect, it } from 'vitest';
import {
  NUTRITION_CACHE_DAYS,
  betterQuick,
  bestOffPack,
  isPackUnit,
  localNutritionGuess,
  nutritionCacheKey,
  offPackNutrition,
  parsePackGrams,
  readNutritionCache,
  writeNutritionCache,
} from '@/lib/itemNutritionQuick';
import type { SuggestResult } from '@/lib/itemNutritionAi';

function memStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    size: () => m.size,
  };
}

const result: SuggestResult = { kcal: 1194, proteinG: 42, carbsG: 216, fatG: 15.6, basis: 'x', confidence: 'high', mismatch: false, fromLabel: true };

describe('nutrition cache', () => {
  it('normalizes case, spaces, punctuation and accents', () => {
    expect(nutritionCacheKey('  Gardenia  Original-Classic ', 'GARDENIA', 'Loaf')).toBe(nutritionCacheKey('gardenia original classic', 'gardenia', 'loaf'));
    expect(nutritionCacheKey('Café latte', '', '')).toBe(nutritionCacheKey('cafe latte', undefined, 'piece'));
    expect(nutritionCacheKey('Milo', 'Nestle', 'tin')).not.toBe(nutritionCacheKey('Milo', 'Nestle', 'pack'));
  });

  it('returns a stored answer for 30 days, then forgets it', () => {
    const s = memStore();
    const item = { name: 'Gardenia bread', brand: 'Gardenia', unit: 'loaf' };
    const t0 = 1_700_000_000_000;
    writeNutritionCache(item, result, t0, s);
    expect(readNutritionCache({ ...item, name: 'gardenia  BREAD' }, t0 + 86_400_000, s)).toEqual(result);
    expect(readNutritionCache(item, t0 + (NUTRITION_CACHE_DAYS + 1) * 86_400_000, s)).toBeNull();
    expect(s.size()).toBe(0);
  });

  it('tolerates junk and missing storage', () => {
    const s = memStore();
    s.setItem(nutritionCacheKey('x', '', ''), '{not json');
    expect(readNutritionCache({ name: 'x' }, Date.now(), s)).toBeNull();
    expect(readNutritionCache({ name: 'x' }, Date.now(), null)).toBeNull();
    expect(() => writeNutritionCache({ name: 'x' }, result, Date.now(), null)).not.toThrow();
  });
});

describe('pack sizes', () => {
  it('reads grams, kilos, litres and multipacks', () => {
    expect(parsePackGrams('Gardenia 600g')).toBe(600);
    expect(parsePackGrams('Milo 1 kg')).toBe(1000);
    expect(parsePackGrams('Dutch Lady 1,5 L')).toBe(1500);
    expect(parsePackGrams('6 x 200ml')).toBe(1200);
    expect(parsePackGrams('Maggi kari')).toBeNull();
    expect(parsePackGrams(undefined)).toBeNull();
  });

  it('knows pack-like units', () => {
    expect(isPackUnit('pack')).toBe(true);
    expect(isPackUnit('')).toBe(true);
    expect(isPackUnit('Bottle')).toBe(true);
    expect(isPackUnit('kg')).toBe(false);
    expect(isPackUnit('dozen')).toBe(false);
  });
});

describe('Open Food Facts whole pack', () => {
  const p = {
    product_name: 'Original Classic',
    brands: 'Gardenia',
    quantity: '600 g',
    product_quantity: 600,
    nutriments: { 'energy-kcal_100g': 199, proteins_100g: 7, carbohydrates_100g: 36, fat_100g: 2.6 },
  };

  it('scales per-100 g label values to the whole pack', () => {
    expect(offPackNutrition(p)).toMatchObject({ kcal: 1194, proteinG: 42, carbsG: 216, fatG: 15.6, confidence: 'high', fromLabel: true });
    expect(offPackNutrition(p)!.basis).toMatch(/Gardenia Original Classic 600 g, Open Food Facts/);
  });

  it('uses the quantity text when product_quantity is missing, and needs a pack size', () => {
    expect(offPackNutrition({ ...p, product_quantity: undefined, quantity: '400g' })?.kcal).toBe(796);
    expect(offPackNutrition({ ...p, product_quantity: undefined, quantity: undefined })).toBeNull();
    expect(offPackNutrition({ ...p, nutriments: {} })).toBeNull();
  });

  it('picks the closest search hit and prefers the size typed in the name', () => {
    const other = { ...p, product_name: 'Chocolate Wafer', brands: 'Julie' };
    expect(bestOffPack([other, p], 'Original Classic', 'Gardenia')).toMatchObject({ kcal: 1194, confidence: 'medium' });
    expect(bestOffPack([p], 'Original Classic 400g', 'Gardenia')?.kcal).toBe(796);
    expect(bestOffPack([other], 'Original Classic', 'Gardenia')).toBeNull();
  });
});

describe('local food list guess', () => {
  const foods = [
    {
      key: 'my-egg',
      name: 'Kampung egg',
      aliases: [],
      serving: '1 egg (50 g)',
      servingG: 50,
      pieceG: 50,
      kcal: 72,
      proteinG: 6.3,
      carbsG: 0.4,
      fatG: 4.8,
      kcalLow: 72,
      kcalHigh: 72,
      source: 'custom',
    },
  ] as never[];

  it('one piece for piece-like units', () => {
    expect(localNutritionGuess({ name: 'Kampung egg', unit: 'piece' }, foods)).toMatchObject({ kcal: 72, fromLabel: false });
  });

  it('scales by the pack size in the name', () => {
    expect(localNutritionGuess({ name: 'Kampung egg 500g', unit: 'pack' }, foods)?.kcal).toBe(720);
  });

  it('gives nothing when unsure', () => {
    expect(localNutritionGuess({ name: 'Kampung egg', unit: 'tray' }, foods)).toBeNull();
    expect(localNutritionGuess({ name: 'zzqx', unit: 'piece' }, foods)).toBeNull();
  });

  it('ranks label answers over guesses', () => {
    const low = { ...result, confidence: 'low' as const, fromLabel: false };
    expect(betterQuick(null, low)).toBe(true);
    expect(betterQuick(low, result)).toBe(true);
    expect(betterQuick(result, low)).toBe(false);
    expect(betterQuick(result, null)).toBe(false);
  });
});
