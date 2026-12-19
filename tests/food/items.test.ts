import { describe, expect, it } from 'vitest';
import { blankItem, itemSuggestions, mealAsItem } from '@/lib/food/items';

describe('itemSuggestions', () => {
  it('needs at least two letters', () => {
    expect(itemSuggestions('')).toEqual([]);
    expect(itemSuggestions('r')).toEqual([]);
  });
  it('suggests local foods with a portion and calories', () => {
    const s = itemSuggestions('roti canai');
    expect(s.length).toBeGreaterThan(0);
    expect(s.length).toBeLessThanOrEqual(4);
    expect(s[0]!.name.toLowerCase()).toContain('roti');
    expect(s[0]!.kcal).toBeGreaterThan(0);
    expect(s[0]!.qty).toBeGreaterThan(0);
    expect(s[0]!.unit).toBeTruthy();
  });
  it('uses the meal builder match first (nasi -> senduk)', () => {
    const s = itemSuggestions('nasi');
    expect(s[0]!.unit).toBe('senduk');
  });
  it('never repeats a name', () => {
    const names = itemSuggestions('teh').map((c) => c.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
  it('includes my own foods', () => {
    const mine = [{ key: 'my:dhal', name: 'Kuah dhal mamak', aliases: [], serving: '1 cup', kcal: 120, proteinG: 6, carbsG: 15, fatG: 4, kcalLow: 100, kcalHigh: 140 }];
    const s = itemSuggestions('kuah dhal', mine as never);
    expect(s.some((c) => c.name === 'Kuah dhal mamak' && c.kcal === 120)).toBe(true);
  });
});

describe('mealAsItem', () => {
  it('turns a single-food meal into its first item', () => {
    expect(mealAsItem('Roti canai', { kcal: 300, proteinG: 6, carbsG: 40, fatG: 12 }, 2, 'piece')).toEqual({
      name: 'Roti canai', kcal: 300, proteinG: 6, carbsG: 40, fatG: 12, qty: 2, unit: 'piece',
    });
  });
  it('fills gaps', () => {
    expect(mealAsItem('  ', {}, 0, '')).toEqual({ name: 'Food', kcal: null, proteinG: null, carbsG: null, fatG: null, qty: 1, unit: 'serving' });
    expect(blankItem().name).toBe('');
  });
});
