import { describe, expect, it } from 'vitest';
import {
  basisLabel,
  basisShort,
  formatBodyWeight,
  formatEnergy,
  formatMass,
  formatVolume,
  gramsTo,
  isLiquid,
  kcalTo,
  kgTo,
  parseUnitPrefs,
  sizeUnit,
  toGrams,
  toKcal,
  toKg,
} from '@/lib/units';
import { basisFactor, basisNeeds, fromBasis, initialBasis, macrosToBasis, parseNutritionSuggestion, rescaleForSizes } from '@/lib/itemNutrition';

describe('energy', () => {
  it('converts kcal and kJ both ways', () => {
    expect(kcalTo(100, 'kj')).toBe(418);
    expect(kcalTo(99.46, 'kcal')).toBe(99.5);
    expect(toKcal(418.4, 'kj')).toBeCloseTo(100, 6);
    expect(toKcal(250, 'kcal')).toBe(250);
    expect(formatEnergy(1194, 'kcal')).toBe('1,194 kcal');
    expect(formatEnergy(99.5, 'kj')).toBe('416 kJ');
  });
});

describe('weight and volume', () => {
  it('round-trips sizes in imperial', () => {
    expect(gramsTo(600, 'imperial', false)).toBe(21.2);
    expect(toGrams(21.164, 'imperial', false)).toBeCloseTo(600, 0);
    expect(gramsTo(1000, 'imperial', true)).toBe(33.8);
    expect(toGrams(33.814, 'imperial', true)).toBeCloseTo(1000, 0);
    expect(gramsTo(600, 'metric', false)).toBe(600);
    expect(sizeUnit('imperial', true)).toBe('fl oz');
    expect(sizeUnit('metric', false)).toBe('g');
  });
  it('formats mass, volume and body weight', () => {
    expect(formatMass(600, 'metric')).toBe('600 g');
    expect(formatMass(1500, 'metric')).toBe('1.5 kg');
    expect(formatMass(600, 'imperial')).toBe('1.3 lb');
    expect(formatMass(200, 'imperial')).toBe('7.1 oz');
    expect(formatVolume(1000, 'metric')).toBe('1 L');
    expect(formatVolume(250, 'imperial')).toBe('8.5 fl oz');
    expect(formatBodyWeight(70, 'imperial')).toBe('154.3 lb');
    expect(kgTo(70, 'metric')).toBe(70);
    expect(toKg(154.32, 'imperial')).toBeCloseTo(70, 1);
  });
  it('spots liquids by unit or name', () => {
    expect(isLiquid('bottle', 'Dutch Lady milk')).toBe(true);
    expect(isLiquid('ml')).toBe(true);
    expect(isLiquid('loaf', 'Roti Gardenia')).toBe(false);
    expect(isLiquid('jar', 'Nutella')).toBe(false);
    expect(isLiquid('can', 'Baked beans')).toBe(false);
  });
});

describe('nutrition basis', () => {
  const loaf = { kcal: 1194, proteinG: 41.4, carbsG: 222, fatG: 13.8 };
  it('finds how many of each basis fit in a whole unit', () => {
    expect(basisFactor('unit', {})).toBe(1);
    expect(basisFactor('100g', { packG: 600 })).toBe(6);
    expect(basisFactor('100g', {})).toBeUndefined();
    expect(basisFactor('serving', { packG: 600, servingG: 50 })).toBe(12);
    expect(basisFactor('serving', { portions: 12 })).toBe(12);
    expect(basisFactor('serving', { servingG: 50 })).toBeUndefined();
    expect(basisNeeds('serving', { packG: 600 })).toEqual({ pack: false, serving: true });
    expect(basisNeeds('100g', {})).toEqual({ pack: true, serving: false });
  });
  it('shows whole-unit values per basis and converts typed values back without loss', () => {
    expect(macrosToBasis(loaf, 6)).toEqual({ kcal: 199, proteinG: 6.9, carbsG: 37, fatG: 2.3 });
    expect(fromBasis(199, 6)).toBe(1194);
    // Switching unit -> 100 g -> serving -> unit keeps the stored whole-unit numbers untouched.
    expect(macrosToBasis(loaf, 1)).toEqual(loaf);
  });
  it('keeps label values on screen when a size changes', () => {
    // 250 kcal per 100 g on a 600 g pack = 1500; the pack is really 400 g -> 1000.
    expect(rescaleForSizes({ kcal: 1500 }, 6, 4).kcal).toBe(1000);
    expect(rescaleForSizes({ kcal: 1500 }, undefined, 4).kcal).toBe(1500);
  });
  it('picks the saved basis, else the device default when it can be shown', () => {
    expect(initialBasis('100g', 'unit', {}, true)).toBe('100g');
    expect(initialBasis('', '100g', {}, false)).toBe('100g');
    expect(initialBasis(undefined, '100g', {}, true)).toBe('unit');
    expect(initialBasis(undefined, '100g', { packG: 600 }, true)).toBe('100g');
  });
  it('wording', () => {
    expect(basisShort('unit', 'jar', false)).toBe('Whole jar');
    expect(basisShort('100g', 'bottle', true)).toBe('100 ml');
    expect(basisLabel('unit', 'jar', false)).toBe('Per whole jar');
    expect(basisLabel('100g', 'loaf', false)).toBe('Per 100 g');
    expect(basisLabel('serving', 'loaf', false)).toBe('Per serving');
  });
  it('reads pack and serving sizes from the AI reply', () => {
    const s = parseNutritionSuggestion({ kcal: 1194, protein_g: 41.4, carbs_g: 222, fat_g: 13.8, pack_g: 600, serving_g: 50, basis: 'x', confidence: 'high' });
    expect(s?.packG).toBe(600);
    expect(s?.servingG).toBe(50);
    const bad = parseNutritionSuggestion({ kcal: 100, pack_g: 50, serving_g: 80, basis: 'x', confidence: 'high' });
    expect(bad?.packG).toBe(50);
    expect(bad?.servingG).toBeUndefined();
  });
});

describe('unit prefs', () => {
  it('falls back to defaults for junk', () => {
    expect(parseUnitPrefs(null)).toEqual({ basis: 'unit', system: 'metric', energy: 'kcal' });
    expect(parseUnitPrefs('{oops')).toEqual({ basis: 'unit', system: 'metric', energy: 'kcal' });
    expect(parseUnitPrefs('{"basis":"100g","system":"imperial","energy":"kj"}')).toEqual({ basis: '100g', system: 'imperial', energy: 'kj' });
  });
});
