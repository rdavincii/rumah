import { describe, expect, it } from 'vitest';
import {
  builderToDraft, builderTotals, localBreakdown, localPartFor, mealTitle, mergeWithLocal, parseAiBreakdown, parseQty,
  partFromFood, partNutrition, setPartKcal, setPartQty, setPartUnit, splitPrice, splitSegments, type BuilderPart,
  componentToPart, editComponent, manualPart, unitChoices,
} from '@/lib/food/mealBuilder';
import { FOODS } from '@/lib/food/foods';
import { draftsToOps } from '@/lib/food/ops';
import type { FoodRef } from '@/lib/food/model';

const names = (ps: BuilderPart[]) => ps.map((p) => p.name);

describe('portion and kcal maths', () => {
  const rice: BuilderPart = {
    id: 'r', name: 'Nasi', qty: 2, unit: 'senduk', units: { senduk: 1, cup: 2, g: 1 / 80 },
    per: { kcal: 104, proteinG: 2.2, carbsG: 22.5, fatG: 0.2 }, source: 'local',
  };

  it('kcal and macros follow the amount', () => {
    expect(partNutrition(rice)).toEqual({ kcal: 208, proteinG: 4.4, carbsG: 45, fatG: 0.4 });
    expect(partNutrition(setPartQty(rice, 3)).kcal).toBe(312);
    expect(partNutrition(setPartQty(rice, 0.5)).kcal).toBe(52);
  });

  it('ignores bad amounts', () => {
    expect(setPartQty(rice, 0)).toBe(rice);
    expect(setPartQty(rice, Number.NaN)).toBe(rice);
  });

  it('switching unit keeps the same amount of food', () => {
    const g = setPartUnit(rice, 'g');
    expect(g.unit).toBe('g');
    expect(g.qty).toBe(160);
    expect(partNutrition(g).kcal).toBe(208);
    const cup = setPartUnit(rice, 'cup');
    expect(cup.qty).toBe(1);
    expect(partNutrition(cup).kcal).toBe(208);
    expect(setPartUnit(rice, 'bogus')).toBe(rice);
  });

  it('typed calories rescale macros and survive amount changes', () => {
    const p = setPartKcal(rice, 300);
    expect(partNutrition(p).kcal).toBe(300);
    expect(partNutrition(p).carbsG).toBeCloseTo(64.9, 1);
    expect(partNutrition(setPartQty(p, 4)).kcal).toBe(600);
    expect(p.source).toBe('manual');
    expect(partNutrition(setPartKcal(rice, null)).kcal).toBeNull();
  });

  it('totals add the parts; unknown parts do not count', () => {
    const unknown: BuilderPart = { ...rice, id: 'u', per: { kcal: null, proteinG: null, carbsG: null, fatG: null } };
    expect(builderTotals([rice, setPartQty(rice, 1)]).kcal).toBe(312);
    expect(builderTotals([rice, unknown]).kcal).toBe(208);
    expect(builderTotals([unknown]).kcal).toBeNull();
  });

  it('parses typed amounts', () => {
    expect(parseQty('2')).toBe(2);
    expect(parseQty('1,5')).toBe(1.5);
    expect(parseQty('1/2')).toBe(0.5);
    expect(parseQty('½')).toBe(0.5);
    expect(parseQty('')).toBeNull();
    expect(parseQty('abc')).toBeNull();
    expect(parseQty('0')).toBeNull();
  });

  it('database servings become per-unit parts', () => {
    const tempe: FoodRef = { key: 'x', name: 'Tempe', aliases: [], serving: '3 pieces', kcal: 210, proteinG: 13, carbsG: 11, fatG: 13, kcalLow: 0, kcalHigh: 0 };
    const p = partFromFood(tempe);
    expect(p.unit).toBe('piece');
    expect(p.qty).toBe(3);
    expect(partNutrition(p).kcal).toBe(210);
    expect(partNutrition(setPartUnit(p, 'serving')).kcal).toBe(210);
  });
});

describe('local matching', () => {
  it('splits nasi + dish (nasi ayam madu)', () => {
    const ps = localBreakdown('nasi ayam madu');
    expect(names(ps)).toEqual(['Nasi', 'Ayam madu']);
    expect(ps[0]).toMatchObject({ qty: 2, unit: 'senduk' });
    expect(ps[1]).toMatchObject({ qty: 1, unit: 'piece' });
    expect(partNutrition(ps[0]!).kcal).toBe(208);
    expect(builderTotals(ps).kcal).toBe(208 + 290);
  });

  it('suggests while still typing', () => {
    expect(names(localBreakdown('nasi ayam ma'))).toEqual(['Nasi', 'Ayam madu']);
    expect(localBreakdown('nasi le')[0]!.name).toBe('Nasi lemak');
  });

  it('keeps whole dishes whole', () => {
    expect(names(localBreakdown('nasi lemak'))).toEqual(['Nasi lemak']);
    expect(names(localBreakdown('nasi goreng kampung'))).toEqual(['Nasi goreng kampung']);
    expect(names(localBreakdown('nasi kandar'))).toEqual(['Nasi kandar']);
    expect(names(localBreakdown('roti canai'))).toEqual(['Roti canai']);
  });

  it('does not double the rice for set dishes', () => {
    const ps = localBreakdown('nasi ayam kunyit');
    expect(names(ps)).toEqual(['Nasi', 'Ayam kunyit']);
  });

  it('splits lists and reads amounts', () => {
    const ps = localBreakdown('2 roti canai, teh tarik');
    expect(names(ps)).toEqual(['Roti canai', 'Teh tarik']);
    expect(ps[0]!.qty).toBe(2);
    expect(partNutrition(ps[0]!).kcal).toBe(600);
    const eggs = localBreakdown('nasi putih with 2 telur goreng and sambal');
    expect(names(eggs)).toEqual(['Nasi putih', 'Telur goreng', 'Sambal']);
    expect(eggs[1]!.qty).toBe(2);
    const scoop = localBreakdown('3 senduk nasi');
    expect(scoop[0]).toMatchObject({ qty: 3, unit: 'senduk' });
  });

  it('finds several foods typed together', () => {
    expect(names(localBreakdown('roti canai teh tarik'))).toEqual(['Roti canai', 'Teh tarik']);
  });

  it('keeps extra words with the food (pedas)', () => {
    expect(names(localBreakdown('nasi ayam madu pedas'))).toEqual(['Nasi', 'Ayam madu pedas']);
  });

  it('unknown foods stay as a named part with no calories', () => {
    const ps = localBreakdown('zzqx special');
    expect(ps).toHaveLength(1);
    expect(ps[0]!.name).toBe('Zzqx special');
    expect(ps[0]!.per.kcal).toBeNull();
  });

  it('prefers my own foods', () => {
    const mine: FoodRef = { key: 'my-nasi-ayam-madu', name: 'Nasi ayam madu', aliases: [], serving: '1 plate', kcal: 640, proteinG: 30, carbsG: 70, fatG: 25, kcalLow: 0, kcalHigh: 0 };
    const ps = localBreakdown('nasi ayam madu', [mine]);
    expect(ps).toHaveLength(1);
    expect(partNutrition(ps[0]!).kcal).toBe(640);
  });

  it('matches one part typed by hand', () => {
    expect(localPartFor('telur goreng')?.per.kcal).toBe(90);
    expect(localPartFor('zzqx')).toBeNull();
  });

  it('splits text and strips prices and filler words', () => {
    expect(splitSegments('nasi, ayam + sambal and teh')).toEqual(['nasi', 'ayam', 'sambal', 'teh']);
    expect(splitPrice('nasi ayam madu rm8.50')).toEqual({ title: 'nasi ayam madu', priceSen: 850 });
    expect(splitPrice('nasi lemak rm5 and teh tarik 2.50').priceSen).toBe(750);
    expect(splitPrice('nasi ayam').priceSen).toBeNull();
    expect(mealTitle('lunch nasi ayam madu tadi')).toBe('Nasi ayam madu');
  });

  it('every food in the table resolves to itself', () => {
    for (const f of FOODS.slice(0, 40)) expect(localBreakdown(f.name).length).toBeGreaterThan(0);
  });
});

describe('AI breakdown', () => {
  const reply = {
    foods: [
      { name: 'nasi putih', qty: 2, unit: 'senduk', gramsPerUnit: 80, kcalPerUnit: 110, proteinPerUnit: 2, carbsPerUnit: 24, fatPerUnit: 0.3 },
      { name: 'Ayam madu', qty: 1, unit: 'pieces', gramsPerUnit: 120, kcalPerUnit: 320, proteinPerUnit: 24, carbsPerUnit: 18, fatPerUnit: 17 },
      { name: 'Mystery sauce', qty: 1, unit: 'tbsp', kcalPerUnit: 50, proteinPerUnit: 90, carbsPerUnit: 90, fatPerUnit: 90 },
      { name: '', qty: 1, unit: 'g', kcalPerUnit: 1 },
    ],
  };

  it('parses tolerant JSON and checks macros', () => {
    const ps = parseAiBreakdown('```json\n' + JSON.stringify(reply) + '\n```');
    expect(names(ps)).toEqual(['Nasi putih', 'Ayam madu', 'Mystery sauce']);
    expect(ps[1]).toMatchObject({ unit: 'piece', qty: 1 });
    expect(partNutrition(ps[1]!).kcal).toBe(320);
    expect(ps[1]!.units.g).toBeCloseTo(1 / 120);
    expect(ps[2]!.per.proteinG).toBeNull(); // macros don't add up -> dropped
    expect(partNutrition(ps[2]!).kcal).toBe(50);
    expect(parseAiBreakdown('nonsense')).toEqual([]);
    expect(parseAiBreakdown({ foods: 'x' })).toEqual([]);
  });

  it('uses our table for foods it knows in the same unit', () => {
    const merged = mergeWithLocal(parseAiBreakdown(reply));
    expect(merged[0]!.source).toBe('local');
    expect(partNutrition(merged[0]!).kcal).toBe(208);
    expect(merged[0]!.qty).toBe(2);
    expect(merged[2]!.source).toBe('ai');
  });
});

describe('saving', () => {
  it('builds one meal with the title as its name and parts as components', () => {
    const ps = localBreakdown('nasi ayam madu');
    const d = builderToDraft('nasi ayam madu', ps, { ts: 1000, mealType: 'Lunch', priceSen: 850 });
    expect(d.item).toBe('Nasi ayam madu');
    expect(d.meal?.foodName).toBe('Nasi ayam madu');
    expect(d.meal?.kcal).toBe(498);
    expect(d.meal?.components).toEqual([
      expect.objectContaining({ name: 'Nasi', qty: 2, unit: 'senduk', kcal: 208 }),
      expect.objectContaining({ name: 'Ayam madu', qty: 1, unit: 'piece', kcal: 290 }),
    ]);
    const ops = draftsToOps([d], { memberId: 'm1', source: 'text' });
    expect(ops.map((o) => (o.t === 'upsert' ? o.table : o.t))).toEqual(['expenses', 'meals']);
  });
});

describe('editing saved meal parts', () => {
  const nasi = { name: 'Nasi', kcal: 208, proteinG: 4.4, carbsG: 45, fatG: 0.4, qty: 2, unit: 'senduk' };

  it('calories and macros rescale with the amount', () => {
    const c = editComponent(nasi, (p) => setPartQty(p, 3));
    expect(c).toMatchObject({ name: 'Nasi', qty: 3, unit: 'senduk', kcal: 312, carbsG: 67.5 });
  });

  it('converts units for known foods and keeps the calories', () => {
    const c = editComponent(nasi, (p) => setPartUnit(p, 'g'));
    expect(c).toMatchObject({ qty: 160, unit: 'g', kcal: 208 });
  });

  it('typed calories become the base for later amount changes', () => {
    const typed = { ...nasi, kcal: 300 };
    expect(editComponent(typed, (p) => setPartQty(p, 1)).kcal).toBe(150);
  });

  it('parts without a portion start as 1 serving', () => {
    const p = componentToPart({ name: 'Mystery', kcal: 400, proteinG: null, carbsG: null, fatG: null });
    expect(p).toMatchObject({ qty: 1, unit: 'serving' });
    expect(partNutrition(setPartQty(p, 0.5)).kcal).toBe(200);
  });

  it('unknown parts can be relabelled to an everyday unit without changing calories', () => {
    const p = setPartKcal(manualPart('Kuih', 2, 'serving'), 240);
    expect(unitChoices(p)).toContain('piece');
    const q = setPartUnit(p, 'piece');
    expect(q.unit).toBe('piece');
    expect(partNutrition(q).kcal).toBe(240);
    expect(partNutrition(setPartQty(q, 3)).kcal).toBe(360);
  });
});
