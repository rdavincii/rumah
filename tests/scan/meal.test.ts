import { describe, expect, it } from 'vitest';
import { hintText, parsePhotoScan, parseSpot } from '@/lib/food/ai';
import { scanToDraft } from '@/lib/food/combined';
import { setSize, sizeOf, timesPart } from '@/lib/food/portionSize';
import { scanFixes, scanHints, seenKey, wasRenamed } from '@/lib/food/scanMemory';
import type { Meal, MealComponent } from '@/lib/food/types';

const TZ = 'Asia/Kuala_Lumpur';
const NOW = Date.UTC(2026, 11, 25, 5);
const DAY = 86_400_000;
const part = (name: string, over: Partial<MealComponent> = {}): MealComponent => ({ name, kcal: 333, proteinG: 21.3, carbsG: 33.3, fatG: 11.1, qty: 1, unit: 'piece', ...over });
const meal = (components: MealComponent[], over: Partial<Meal> = {}) => ({ memberId: 'me', ts: NOW - DAY, foodName: components[0]?.name ?? 'x', components, ...over }) as Meal;
const scan = (...items: unknown[]) => parsePhotoScan({ kind: 'meal', mealName: 'Lunch', items });

describe('small, normal and big', () => {
  it('changes the numbers and comes back to exactly the same ones', () => {
    const c = part('Fried chicken');
    const small = setSize(c, 'small');
    expect(small).toMatchObject({ kcal: 250, size: 'small', qty: 1 });
    const big = setSize(small, 'large');
    expect(big.kcal).toBe(450);
    expect(setSize(big, 'regular')).toEqual(c);
    expect(sizeOf(c)).toBe('regular');
    expect(setSize(c, 'regular')).toBe(c);
  });
  it('comes close for a size saved earlier, and leaves unknown numbers unknown', () => {
    const saved = JSON.parse(JSON.stringify(setSize(part('x'), 'large'))) as MealComponent;
    expect(Math.abs(setSize(saved, 'regular').kcal! - 333)).toBeLessThanOrEqual(1);
    expect(setSize(saved, 'regular').size).toBeUndefined();
    expect(timesPart(part('x', { kcal: null, fatG: null }), 2)).toMatchObject({ kcal: null, fatG: null, proteinG: 42.6 });
  });
});

describe('where a food is in the photo', () => {
  it('turns the reader’s box into a place, and drops an impossible one', () => {
    expect(parseSpot([100, 200, 300, 600])).toEqual({ x: 0.2, y: 0.1, w: 0.4, h: 0.2 });
    for (const x of [null, [1, 2, 3], [0, 0, 5, 5], [300, 200, 100, 600], [0, 0, 1200, 500], ['a', 0, 1, 2]]) expect(parseSpot(x)).toBeNull();
  });
  it('trusts no places when every food has the same one', () => {
    const box = [0, 0, 1000, 1000];
    expect(scan({ name: 'Rice', kcal: 200, box }, { name: 'Egg', kcal: 80, box }).items.map((i) => i.spot)).toEqual([undefined, undefined]);
    expect(scan({ name: 'Rice', kcal: 200, box }).items[0]!.spot).toBeTruthy();
  });
  it('keeps other foods it could be, without copies', () => {
    const s = scan({ name: 'Fried chicken', kcal: 300, alts: [{ name: 'Rendang', kcal: 310 }, { name: 'rendang', kcal: 1 }, { name: 'Fried Chicken', kcal: 2 }, { name: 'No numbers' }] });
    expect(s.items[0]).toMatchObject({ unsure: true, alts: [{ name: 'Rendang', kcal: 310 }] });
  });
});

describe('a meal photo becomes a draft', () => {
  it('does not count five sticks of satay as five plates', () => {
    const d = scanToDraft(scan({ name: 'Satay', servings: 5, unit: 'stick', grams: 150, kcal: 330, proteinG: 25, carbsG: 15, fatG: 18 }), [], NOW, TZ);
    expect(d.meal!.kcal).toBeGreaterThan(180);
    expect(d.meal!.kcal).toBeLessThan(600);
  });
  it('remembers places, weights and doubts for the screen only', () => {
    const d = scanToDraft(scan({ name: 'Contoh pie', kcal: 300, grams: 120, box: [0, 0, 500, 500], unsure: true, alts: [{ name: 'Contoh tart', kcal: 280 }] }), [], NOW, TZ);
    expect(d.scan!['contoh pie']).toMatchObject({ spot: { x: 0, y: 0, w: 0.5, h: 0.5 }, grams: 120, unsure: true, alts: [{ name: 'Contoh tart', kcal: 280 }] });
    expect(JSON.stringify(d.meal!.components)).not.toContain('spot');
  });
});

describe('learning from what was fixed', () => {
  const fixed = [
    meal([part('Ayam berempah', { seen: 'Contoh fried chicken', kcal: 350 }), setSize(part('Contoh rice', { seen: 'Contoh rice', kcal: 400 }), 'small')]),
    meal([part('Contoh fried chicken', { seen: 'Contoh fried chicken' })], { ts: NOW - 5 * DAY }),
    meal([part('Somebody else’s', { seen: 'Contoh pie' })], { memberId: 'sam' }),
  ];
  const fixes = scanFixes(fixed, 'me');

  it('takes the last correction, the person’s own before anyone else’s', () => {
    expect(fixes.get('contoh fried chicken')!.name).toBe('Ayam berempah');
    expect(fixes.get('contoh pie')!.name).toBe('Somebody else’s');
    const both = scanFixes([meal([part('Theirs', { seen: 'Pie' })], { memberId: 'sam', ts: NOW }), meal([part('Mine', { seen: 'Pie' })], { ts: 1 })], 'me');
    expect(both.get('pie')!.name).toBe('Mine');
  });
  it('uses the right food and the same size next time, with the reader’s own answer one tap away', () => {
    const d = scanToDraft(scan({ name: 'Contoh Fried Chicken', servings: 2, unit: 'piece', kcal: 600, unsure: true }, { name: 'Contoh rice', kcal: 200 }), [], NOW, TZ, fixes);
    const [chicken, rice] = d.meal!.components!;
    expect(chicken).toMatchObject({ name: 'Ayam berempah', kcal: 700, qty: 2, seen: 'Contoh Fried Chicken' });
    expect(rice).toMatchObject({ kcal: 150, size: 'small' });
    const note = d.scan!['contoh fried chicken']!;
    expect(note).toMatchObject({ learned: true, alts: [{ name: 'Contoh Fried Chicken', kcal: 600 }] });
    expect(note.unsure).toBeUndefined();
  });
  it('keeps typed calories', () => {
    const typed = scanFixes([meal([part('Contoh soup', { seen: 'Contoh soup', kcal: 90, unit: 'bowl', typed: true })])], 'me');
    expect(scanToDraft(scan({ name: 'Contoh soup', kcal: 250, unit: 'bowl' }), [], NOW, TZ, typed).meal!.kcal).toBe(90);
  });
  it('never takes from stock again by itself', () => {
    const f = scanFixes([meal([part('Milo', { seen: 'Contoh drink', itemId: 'milo', eventId: 'e1' })])], 'me');
    const c = scanToDraft(scan({ name: 'Contoh drink', kcal: 100, unit: 'piece' }), [], NOW, TZ, f).meal!.components![0]!;
    expect([c.name, c.itemId, c.eventId]).toEqual(['Milo', undefined, undefined]);
  });
  it('tells the reader what this person eats and what it got wrong', () => {
    const h = scanHints([...fixed, meal([part('Teh tarik')]), meal([part('Teh Tarik')], { ts: NOW - 2 * DAY }), meal([part('Old')], { ts: NOW - 300 * DAY }), meal([part('Old')], { ts: NOW - 301 * DAY })], 'me', NOW);
    expect(h.usual).toEqual(['Teh tarik']);
    expect(h.wrong).toContainEqual({ seen: 'Contoh fried chicken', name: 'Ayam berempah' });
    expect(hintText(h)).toContain('"Contoh fried chicken" was really "Ayam berempah"');
    expect([hintText(undefined), hintText({ usual: [], wrong: [] })]).toEqual(['', '']);
  });
  it('reads names without caring for capitals or accents', () => {
    expect(seenKey('  Crème Brûlée! ')).toBe('creme brulee');
    expect(wasRenamed(part('nasi LEMAK', { seen: 'Nasi lemak' }))).toBe(false);
    expect(wasRenamed(part('Nasi lemak'))).toBe(false);
  });
});
