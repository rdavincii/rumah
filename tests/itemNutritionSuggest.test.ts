import { describe, expect, it } from 'vitest';
import { parseNutritionSuggestion, suggestPrompt } from '@/lib/itemNutrition';

const good = { kcal: 1194, protein_g: 42, carbs_g: 216, fat_g: 15.6, basis: 'Gardenia Original Classic 600 g loaf, label values', confidence: 'high' };

describe('AI nutrition suggestion', () => {
  it('accepts a consistent answer as given', () => {
    expect(parseNutritionSuggestion(good)).toEqual({
      kcal: 1194,
      proteinG: 42,
      carbsG: 216,
      fatG: 15.6,
      basis: 'Gardenia Original Classic 600 g loaf, label values',
      confidence: 'high',
      mismatch: false,
    });
  });

  it('reads a fenced JSON string and numeric strings', () => {
    const s = parseNutritionSuggestion('```json\n{"kcal":"250","protein_g":"10","carbs_g":30,"fat_g":10,"basis":"x","confidence":"medium"}\n```');
    expect(s).toMatchObject({ kcal: 250, proteinG: 10, carbsG: 30, fatG: 10, confidence: 'medium' });
  });

  it('rejects junk, NaN, zero and negative calories', () => {
    expect(parseNutritionSuggestion('not json')).toBeNull();
    expect(parseNutritionSuggestion(null)).toBeNull();
    expect(parseNutritionSuggestion([good])).toBeNull();
    expect(parseNutritionSuggestion({ ...good, kcal: NaN })).toBeNull();
    expect(parseNutritionSuggestion({ ...good, kcal: 0 })).toBeNull();
    expect(parseNutritionSuggestion({ ...good, kcal: -5 })).toBeNull();
  });

  it('flags low confidence when kcal is more than 25% off 4P + 4C + 9F', () => {
    // 4*42 + 4*216 + 9*15.6 = 1172; 2000 is far off.
    const s = parseNutritionSuggestion({ ...good, kcal: 2000 });
    expect(s).toMatchObject({ mismatch: true, confidence: 'low' });
    // 20% off is still fine.
    expect(parseNutritionSuggestion({ ...good, kcal: 1400 })).toMatchObject({ mismatch: false, confidence: 'high' });
  });

  it('clamps impossible amounts and lowers confidence', () => {
    const s = parseNutritionSuggestion({ kcal: 99999, protein_g: 10, carbs_g: 4900, fat_g: 99999, basis: '', confidence: 'high' });
    expect(s?.kcal).toBe(20000);
    expect(s?.fatG).toBe(2200);
    expect(s?.confidence).toBe('low');
  });

  it('drops bad macros instead of guessing, and says so', () => {
    const s = parseNutritionSuggestion({ kcal: 300, protein_g: 'lots', carbs_g: -1, fat_g: 5, confidence: 'high' });
    expect(s).toMatchObject({ kcal: 300, proteinG: undefined, carbsG: undefined, fatG: 5, confidence: 'low', mismatch: false, basis: '' });
  });

  it('asks for the whole unit, with brand, unit, portions and label', () => {
    const p = suggestPrompt({
      name: 'Roti Original Classic',
      brand: 'Gardenia',
      unit: 'loaf',
      portions: 12,
      portionName: 'slices',
      label: { name: 'Original Classic', serving: '100 g', kcal: 265, proteinG: 9, carbsG: 48, fatG: 3.5 },
    });
    expect(p).toContain('"Gardenia Roti Original Classic"');
    expect(p).toContain('ONE WHOLE loaf');
    expect(p).toContain('12 slices');
    expect(p).toContain('per 100 g: 265 kcal');
    expect(suggestPrompt({ name: 'Eggs "big"' })).toContain('"Eggs  big"');
  });
});
