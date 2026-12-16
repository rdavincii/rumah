import { describe, expect, it } from 'vitest';
import { consumeItem, tapAmount } from '@/lib/actions';
import { amountLabel, plural, singular, stockLabel, usedLabel } from '@/lib/format';
import { applyOps } from '@/lib/ops';
import type { Item, Tables } from '@/lib/types';
import { emptyTables } from '@/lib/types';

const bread = (over: Partial<Item> = {}): Item => ({
  id: 'b1',
  name: 'Gardenia',
  category: 'pantry',
  unit: 'loaf',
  qty: 1,
  lowThreshold: 0,
  useStep: 1,
  usesPerUnit: 14,
  portionName: 'slice',
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('portions (1 loaf = 14 slices)', () => {
  it('one tap of Used takes one slice, not the loaf', () => {
    const item = bread();
    expect(tapAmount(item)).toBeCloseTo(1 / 14);
    const ops = consumeItem(item, {});
    expect(ops[1]).toMatchObject({ t: 'inc', field: 'qty' });
    expect((ops[1] as { delta: number }).delta).toBeCloseTo(-1 / 14, 3);
  });

  it('14 taps finish the loaf exactly, the 15th does nothing', () => {
    let t: Tables = { ...emptyTables(), items: [bread({ qty: 2 })] };
    for (let i = 0; i < 14; i++) t = applyOps(t, consumeItem(t.items[0]!, {}));
    expect(t.items[0]!.qty).toBeCloseTo(1, 6);
    expect(stockLabel(t.items[0]!)).toBe('1 loaf');
    for (let i = 0; i < 14; i++) t = applyOps(t, consumeItem(t.items[0]!, {}));
    expect(t.items[0]!.qty).toBe(0);
    expect(consumeItem(t.items[0]!, {})).toEqual([]);
  });

  it('labels stock as loaves + slices', () => {
    expect(stockLabel(bread({ qty: 1 }))).toBe('1 loaf');
    expect(stockLabel(bread({ qty: 13 / 14 }))).toBe('13 slices');
    expect(stockLabel(bread({ qty: 1 + 1 / 14 }))).toBe('1 loaf + 1 slice');
    expect(stockLabel(bread({ qty: 0 }))).toBe('0 slices');
    expect(usedLabel(bread(), 2 / 14)).toBe('2 slices');
    expect(amountLabel({ unit: 'bottle', usesPerUnit: 120, portionName: 'pumps' }, 0.5)).toBe('60 pumps');
  });

  it('works for skincare pumps with a bigger step', () => {
    const cleanser = bread({ name: 'Cosmoderm', unit: 'bottle', usesPerUnit: 120, portionName: 'pump', useStep: 2, qty: 1 });
    const t = applyOps({ ...emptyTables(), items: [cleanser] }, consumeItem(cleanser, {}));
    expect(stockLabel(t.items[0]!)).toBe('118 pumps');
  });

  it('items without portions behave as before', () => {
    const rice = bread({ usesPerUnit: undefined, unit: 'kg', qty: 5, useStep: 0.5 });
    expect((consumeItem(rice, {})[1] as { delta: number }).delta).toBe(-0.5);
    expect(stockLabel(rice)).toBe('5 kg');
  });

  it('singular / plural', () => {
    expect(singular('slices')).toBe('slice');
    expect(singular('sachets')).toBe('sachet');
    expect(singular('glass')).toBe('glass');
    expect(plural('slice', 2)).toBe('slices');
    expect(plural('glass', 2)).toBe('glasses');
    expect(plural('pump', 1)).toBe('pump');
  });
});
