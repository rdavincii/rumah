import { describe, expect, it } from 'vitest';
import {
  draftsStockOps, inventoryFoods, itemComponent, kcalPerPortion, needsStock, portionWord, stockUseOps,
} from '@/lib/food/inventoryParts';
import { bestOnlineMatch, replaceItem } from '@/lib/food/items';
import type { Draft } from '@/lib/food/model';
import type { MealComponent } from '@/lib/food/types';
import type { Item, ItemEvent, Op } from '@/lib/types';

const base: Item = {
  id: 'bread', name: 'Gardenia bread', category: 'pantry', unit: 'loaf', qty: 1, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01',
  usesPerUnit: 12, portionName: 'slice', unitKcal: 1194,
};
const tin: Item = { ...base, id: 'tin', name: 'Sardines', unit: 'tin', qty: 2, usesPerUnit: undefined, portionName: undefined, unitKcal: 300 };
const soap: Item = { ...base, id: 'soap', name: 'Soap', category: 'bath' as Item['category'] };
const ctx = { memberId: 'm1' };

const evOps = (ops: Op[]) => ops.filter((o) => o.t === 'upsert' && o.table === 'events');
const incs = (ops: Op[]) => ops.filter((o): o is Extract<Op, { t: 'inc' }> => o.t === 'inc');

describe('inventory items in meals', () => {
  it('names the portion and gives kcal per portion', () => {
    expect(portionWord(base)).toBe('slice');
    expect(portionWord(tin)).toBe('tin');
    expect(kcalPerPortion(base)).toBe(100); // 1194 / 12 = 99.5
    const c = itemComponent(base, [], 2);
    expect(c).toMatchObject({ name: 'Gardenia bread', qty: 2, unit: 'slice', itemId: 'bread', kcal: 199 });
    expect(needsStock(c)).toBe(true);
  });

  it('lists food items only, in stock first', () => {
    const out = { ...tin, id: 'out', name: 'Anchovies', qty: 0 };
    const list = inventoryFoods([soap, out, tin, base, { ...base, id: 'old', archived: true }]);
    expect(list.map((i) => i.id)).toEqual(['bread', 'tin', 'out']);
    expect(inventoryFoods([base, tin], 'sard').map((i) => i.id)).toEqual(['tin']);
  });

  it('takes stock once and stamps the event id', () => {
    const r = stockUseOps([itemComponent(base, [], 2)], undefined, [base], ctx);
    expect(r.used).toBe(1);
    expect(evOps(r.ops)).toHaveLength(1);
    expect(incs(r.ops)[0]).toMatchObject({ table: 'items', id: 'bread', delta: expect.closeTo(-2 / 12, 4) });
    expect(r.parts[0]!.eventId).toBeTruthy();
    // Saving the edited meal again never takes it twice.
    const again = stockUseOps(r.parts, r.parts, [base], ctx);
    expect(again.ops).toEqual([]);
    expect(again.parts).toEqual(r.parts);
  });

  it('puts stock back when a stocked item is removed', () => {
    const r = stockUseOps([itemComponent(tin)], undefined, [tin], ctx);
    const ev = (evOps(r.ops)[0] as Extract<Op, { t: 'upsert' }>).row as unknown as ItemEvent;
    const back = stockUseOps([], r.parts, [tin], ctx, [ev]);
    expect(back.ops).toEqual([
      { t: 'delete', table: 'events', id: ev.id },
      { t: 'inc', table: 'items', id: 'tin', field: 'qty', delta: 1 },
    ]);
  });

  it('two items from the same stock take from what is left', () => {
    const one: Item = { ...tin, qty: 1 };
    const r = stockUseOps([itemComponent(one), itemComponent(one)], undefined, [one], ctx);
    expect(r.used).toBe(1);
    expect(r.parts[1]!.eventId).toBe('');
    expect(needsStock(r.parts[1]!)).toBe(false);
  });

  it('leaves unlinked items alone', () => {
    const plain: MealComponent = { name: 'Nasi', kcal: 200, proteinG: null, carbsG: null, fatG: null, qty: 1, unit: 'senduk' };
    expect(stockUseOps([plain], undefined, [base], ctx)).toEqual({ parts: [plain], ops: [], used: 0 });
  });

  it('drafts: only eaten meals take stock, running across drafts', () => {
    const one: Item = { ...tin, qty: 1 };
    const draft = (eaten: boolean) => ({ item: 'Sardines', meal: { eaten, components: [itemComponent(one)] } }) as unknown as Draft;
    const r = draftsStockOps([draft(true), draft(false), draft(true)], [one], ctx);
    expect(r.used).toBe(1);
    expect(incs(r.ops)).toHaveLength(1);
    expect(r.drafts[0]!.meal!.components![0]!.eventId).toBeTruthy();
    expect(r.drafts[1]!.meal!.components![0]!.eventId).toBeUndefined();
    expect(r.drafts[2]!.meal!.components![0]!.eventId).toBe('');
  });

  it('online fill only takes a result that fits every typed word', () => {
    const found = [{ name: 'Salmon, sockeye, canned' }, { name: 'Roti canai, plain' }];
    expect(bestOnlineMatch('roti can', found)).toBe(1);
    expect(bestOnlineMatch('roti telur', found)).toBe(-1);
    expect(bestOnlineMatch('', found)).toBe(-1);
  });

  it('replaceItem swaps the row and never adds one', () => {
    const a = itemComponent(base);
    const b = itemComponent(tin);
    const out = replaceItem([a, a], 1, b);
    expect(out).toHaveLength(2);
    expect(out[1]).toBe(b);
  });
});
