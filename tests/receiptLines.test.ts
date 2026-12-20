import { describe, expect, it } from 'vitest';
import {
  findDuplicateReceipt,
  forgetReceiptNameOps,
  learnReceiptNameOps,
  matchReceiptLine,
  normaliseParsedReceipt,
  normaliseReceiptName,
  normaliseStore,
  packGSuggestion,
  parsePackSize,
  shoppingTickOps,
  spreadDiscounts,
  type ReceiptLine,
} from '@/lib/receipt';
import { zonedToEpoch } from '@/lib/food/time';
import type { Expense } from '@/lib/food/types';
import type { Item, Receipt, ShoppingEntry } from '@/lib/types';

const item = (id: string, name: string, extra: Partial<Item> = {}): Item => ({
  id,
  name,
  category: 'pantry',
  unit: 'pack',
  qty: 1,
  lowThreshold: 0,
  useStep: 1,
  createdAt: '2026-01-01',
  ...extra,
});

const line = (name: string, total: number, extra: Partial<ReceiptLine> = {}): ReceiptLine => ({ name, qty: 1, unitPrice: total, total, ...extra });
const sumSen = (ls: { total: number }[]) => ls.reduce((s, l) => s + Math.round(l.total * 100), 0);

describe('normaliseReceiptName', () => {
  it('drops prices, codes, punctuation and tax flags but keeps the size', () => {
    expect(normaliseReceiptName('MUNCHYS OATKRUNCH 208G  7.49 SR')).toBe('munchys oatkrunch 208g');
    expect(normaliseReceiptName('9556001234567 DUTCH LADY F/CRM 1.5L RM12.90')).toBe('dutch lady f crm 1.5l');
    expect(normaliseReceiptName("Lotus's Beras Wangi 5kg *2 Z")).toBe('lotus s beras wangi 5kg');
    expect(normaliseReceiptName('  ')).toBe('');
    expect(normaliseReceiptName(undefined)).toBe('');
  });
});

describe('matchReceiptLine', () => {
  const oat = item('oat', 'Oat Krunch', { brand: 'Munchys', receiptNames: ['munchys oatkrunch 208g'] });
  const milk = item('milk', 'Fresh milk', { barcode: '9556001234567' });
  const milo = item('milo', 'Milo', { brand: 'Nestle' });
  const old = item('old', 'Milo 2kg', { archived: true, receiptNames: ['milo 2kg'] });
  const items = [oat, milk, milo, old];

  it('uses a learned receipt name first, without asking', () => {
    expect(matchReceiptLine({ name: 'Munchys Oat Krunch Crackers 208g', rawName: 'MUNCHYS OATKRUNCH 208G 7.49' }, items)).toMatchObject({
      item: { id: 'oat' },
      how: 'learned',
      confirm: false,
      score: 1,
    });
  });

  it('then the barcode, ignoring leading zeros and spaces', () => {
    expect(matchReceiptLine({ name: 'Something else', barcode: '0 9556001234567' }, items)).toMatchObject({ item: { id: 'milk' }, how: 'barcode', confirm: false });
  });

  it('then a fuzzy guess that needs confirming, skipping archived items', () => {
    expect(matchReceiptLine({ name: 'Nestle Milo 1kg' }, items)).toMatchObject({ item: { id: 'milo' }, how: 'fuzzy', confirm: true });
    expect(matchReceiptLine({ name: 'Milo 2kg' }, items)?.item.id).toBe('milo');
    expect(matchReceiptLine({ name: 'Kicap manis' }, items)).toBeNull();
  });
});

describe('learnReceiptNameOps', () => {
  it('adds the name newest first and takes it off another item', () => {
    const a = item('a', 'Milo', { receiptNames: ['milo 1kg'] });
    const b = item('b', 'Milo sachets', { receiptNames: ['nestle milo 3in1', 'milo act 2 1kg'] });
    const ops = learnReceiptNameOps(a, 'MILO ACT-2 1KG 19.90', [a, b]);
    expect(ops).toEqual([
      { t: 'upsert', table: 'items', row: { id: 'a', receiptNames: ['milo act 2 1kg', 'milo 1kg'] } },
      { t: 'upsert', table: 'items', row: { id: 'b', receiptNames: ['nestle milo 3in1'] } },
    ]);
  });

  it('does nothing when already learned, clears an emptied list, and caps the list', () => {
    const a = item('a', 'Milo', { receiptNames: ['milo 1kg'] });
    expect(learnReceiptNameOps(a, 'Milo 1kg', [a])).toEqual([]);
    const b = item('b', 'Other', { receiptNames: ['milo 1kg'] });
    const c = item('c', 'Milo');
    expect(learnReceiptNameOps(c, 'milo 1kg', [b, c])).toEqual([
      { t: 'upsert', table: 'items', row: { id: 'c', receiptNames: ['milo 1kg'] } },
      { t: 'upsert', table: 'items', row: { id: 'b', receiptNames: '' } },
    ]);
    const full = item('f', 'Full', { receiptNames: Array.from({ length: 10 }, (_, i) => `name ${i}`) });
    const [op] = learnReceiptNameOps(full, 'newest', [full]);
    expect((op as unknown as { row: { receiptNames: string[] } }).row.receiptNames).toHaveLength(10);
    expect((op as unknown as { row: { receiptNames: string[] } }).row.receiptNames[0]).toBe('newest');
    expect(learnReceiptNameOps(full, ' 7.49 ', [full])).toEqual([]);
  });

  it('forgets a name', () => {
    const a = item('a', 'Milo', { receiptNames: ['milo 1kg', 'milo act 2'] });
    expect(forgetReceiptNameOps(a, 'milo 1kg')).toEqual([{ t: 'upsert', table: 'items', row: { id: 'a', receiptNames: ['milo act 2'] } }]);
    expect(forgetReceiptNameOps(a, 'nope')).toEqual([]);
  });
});

describe('parsePackSize', () => {
  it.each([
    ['MUNCHYS OATKRUNCH 208G', { grams: 208, text: '208G' }],
    ['Beras Wangi 5kg', { grams: 5000 }],
    ['Dutch Lady 1.5L', { ml: 1500 }],
    ['Susu 1 ltr', { ml: 1000 }],
    ['Shampoo 400ml', { ml: 400 }],
    ['Milo 3in1 6 x 30g', { grams: 180, count: 6, eachGrams: 30, text: '6 x 30g' }],
    ['Mineral water 500ml x6', { ml: 3000, count: 6, eachMl: 500 }],
    ['Spritzer 1.5Lx12', { ml: 18000, count: 12, eachMl: 1500 }],
    ['Tissue Premier x6', { count: 6 }],
    ['Telur gred A 30S', { count: 30 }],
  ])('%s', (name, want) => {
    expect(parsePackSize(name)).toMatchObject(want);
  });

  it('returns null without a size and ignores prices', () => {
    expect(parsePackSize('Kicap manis')).toBeNull();
    expect(parsePackSize('Gula 7.49')).toBeNull();
    expect(parsePackSize('')).toBeNull();
  });

  it('suggests packG only when the item has none', () => {
    expect(packGSuggestion({ name: 'Oat Krunch' }, 'MUNCHYS OATKRUNCH 208G')).toBe(208);
    expect(packGSuggestion({ name: 'Oat Krunch', packG: 200 }, 'MUNCHYS OATKRUNCH 208G')).toBeUndefined();
    expect(packGSuggestion({ name: 'Susu 1L' })).toBe(1000);
    expect(packGSuggestion({ name: 'Bread' }, 'Gardenia')).toBeUndefined();
  });
});

describe('spreadDiscounts', () => {
  it('takes a discount off the line above it', () => {
    const r = spreadDiscounts([line('Milo 1kg', 21.9), line('Promo', -2, { discount: true }), line('Gula 1kg', 3)]);
    expect(r.lines.map((l) => [l.name, l.total, l.unitPrice])).toEqual([
      ['Milo 1kg', 19.9, 19.9],
      ['Gula 1kg', 3, 3],
    ]);
    expect(r.leftoverRM).toBe(0);
  });

  it('works per unit for qty > 1 and keeps the money adding up', () => {
    const input = [{ name: 'Yogurt', qty: 3, unitPrice: 2.5, total: 7.5 }, line('LESS', -1)];
    const r = spreadDiscounts(input);
    expect(r.lines[0]).toMatchObject({ qty: 3, total: 6.5, unitPrice: 2.17 });
    expect(sumSen(r.lines) + Math.round(r.leftoverRM * 100)).toBe(sumSen(input));
  });

  it('spreads bill-wide discounts by value, skipping fees, exactly to the sen', () => {
    const input = [line('Milo', 20), line('Gula', 3.33), line('Roti', 6.67), line('SST 6%', 1.8), line('Member voucher', -3, { discount: true })];
    const r = spreadDiscounts(input);
    expect(r.lines.map((l) => l.total)).toEqual([18, 3, 6, 1.8]);
    expect(sumSen(r.lines) + Math.round(r.leftoverRM * 100)).toBe(sumSen(input));
  });

  it('spreads a discount at the top, never goes below zero, and reports what it could not place', () => {
    const a = spreadDiscounts([line('Discount', -1), line('A', 1), line('B', 3)]);
    expect(a.lines.map((l) => l.total)).toEqual([0.75, 2.25]);
    const b = spreadDiscounts([line('A', 1), line('Less', -3), line('B', 1)]);
    expect(b.lines.map((l) => l.total)).toEqual([0, 0]);
    expect(b.leftoverRM).toBe(-1);
    const c = spreadDiscounts([line('Rounding', 0.02), line('Voucher', -5)]);
    expect(c.lines.map((l) => l.total)).toEqual([0.02]);
    expect(c.leftoverRM).toBe(-5);
  });

  it('treats any negative total as a discount and leaves lines without discounts alone', () => {
    const r = spreadDiscounts([line('A', 4.2), line('A disc', -0.2)]);
    expect(r.lines).toEqual([line('A', 4)]);
    const same = [{ name: 'B', qty: 2, unitPrice: 1.99, total: 3.98 }];
    expect(spreadDiscounts(same).lines).toEqual(same);
  });
});

describe('findDuplicateReceipt', () => {
  const tz = 'Asia/Kuala_Lumpur';
  const ts = zonedToEpoch('2026-12-19', 18, 30, tz);
  const receipts: Receipt[] = [{ id: 'r1', store: "Lotus's", date: '2026-12-19', total: 50.9, itemCount: 6 }];
  const exp = (id: string, amountSen: number, extra: Partial<Expense> = {}): Expense => ({
    id,
    ts,
    item: 'x',
    merchant: 'AEON BIG (M) SDN BHD',
    category: 'Groceries',
    amountSen,
    currency: 'MYR',
    scope: 'household',
    source: 'receipt',
    ...extra,
  });

  it('finds the same shop, day and total within a sen', () => {
    expect(findDuplicateReceipt({ receipts, expenses: [] }, { store: "LOTUS'S STORES (M) SDN BHD", date: '2026-12-19', totalSen: 5091, tz })).toMatchObject({
      receiptId: 'r1',
      totalSen: 5090,
    });
    expect(findDuplicateReceipt({ receipts, expenses: [] }, { store: "Lotus's", date: '2026-12-19', totalSen: 5092, tz })).toBeNull();
    expect(findDuplicateReceipt({ receipts, expenses: [] }, { store: "Lotus's", date: '2026-12-20', totalSen: 5090, tz })).toBeNull();
    expect(findDuplicateReceipt({ receipts, expenses: [] }, { store: 'Mydin', date: '2026-12-19', totalSen: 5090, tz })).toBeNull();
  });

  it('checks receipt spends: one spend with lines, or older per-line spends summed', () => {
    const one = [exp('e1', 3450), exp('e2', 3450, { source: 'manual' as Expense['source'] })];
    expect(findDuplicateReceipt({ receipts: [], expenses: one }, { store: 'Aeon Big', date: '2026-12-19', totalSen: 3450, tz })).toMatchObject({ expenseId: 'e1' });
    const split = [exp('a', 1000, { receiptId: 'rx' }), exp('b', 2450, { receiptId: 'rx' })];
    expect(findDuplicateReceipt({ receipts: [], expenses: split }, { store: 'aeon big', date: '2026-12-19', totalSen: 3450, tz })).toMatchObject({ receiptId: 'rx', expenseId: 'a' });
    expect(findDuplicateReceipt({ receipts: [], expenses: split }, { store: 'aeon big', date: '2026-12-19', totalSen: 1000, tz })).toBeNull();
  });

  it('matches any shop when either store is blank', () => {
    expect(findDuplicateReceipt({ receipts, expenses: [] }, { store: '', date: '2026-12-19', totalSen: 5090, tz })?.receiptId).toBe('r1');
  });

  it('normalises store names', () => {
    expect(normaliseStore("LOTUS'S STORES (M) SDN. BHD.")).toBe(normaliseStore("Lotus's"));
    expect(normaliseStore('99 Speedmart')).toBe('99speedmart');
  });
});

describe('shoppingTickOps', () => {
  it('removes the list entries for the bought items only', () => {
    const shopping: ShoppingEntry[] = [
      { id: 's1', itemId: 'a', qty: 1, createdAt: '' },
      { id: 's2', itemId: 'b', qty: 1, createdAt: '' },
      { id: 's3', text: 'Batteries', qty: 1, createdAt: '' },
      { id: 's4', itemId: 'a', qty: 1, checked: true, createdAt: '' },
    ];
    expect(shoppingTickOps(shopping, ['a', 'z'])).toEqual([
      { t: 'delete', table: 'shopping', id: 's1' },
      { t: 'delete', table: 'shopping', id: 's4' },
    ]);
    expect(shoppingTickOps(shopping, [])).toEqual([]);
  });
});

describe('normaliseParsedReceipt', () => {
  it('reads the new fields and tolerates strings and old replies', () => {
    const r = normaliseParsedReceipt({
      store: "Lotus's",
      date: '19/12/2026',
      time: '6:05 PM',
      total: 'RM 25.40',
      items: [
        { name: 'Munchys Oat Krunch 208g', rawName: 'MUNCHYS OATKRUNCH 208G', qty: '1', unitPrice: '7.49', total: '7.49', barcode: '9556 0011 2345 6', category: 'Groceries' },
        { name: 'Promo Oat Krunch', total: 1, discount: true },
        { name: 'Yogurt', qty: 3, unitPrice: 2.5 },
        { name: 'Less', total: '-0.50' },
        { name: '', total: 0 },
        'junk',
      ],
    });
    expect(r).toEqual({
      store: "Lotus's",
      date: '2026-12-19',
      time: '18:05',
      total: 25.4,
      items: [
        { name: 'Munchys Oat Krunch 208g', rawName: 'MUNCHYS OATKRUNCH 208G', qty: 1, unitPrice: 7.49, total: 7.49, barcode: '9556001123456', category: 'Groceries' },
        { name: 'Promo Oat Krunch', qty: 1, unitPrice: -1, total: -1, discount: true },
        { name: 'Yogurt', qty: 3, unitPrice: 2.5, total: 7.5 },
        { name: 'Less', qty: 1, unitPrice: -0.5, total: -0.5, discount: true },
      ],
    });
  });

  it('copes with nothing useful', () => {
    expect(normaliseParsedReceipt(null)).toEqual({ items: [] });
    expect(normaliseParsedReceipt({ store: 'A', date: '2026-12-19', items: [{ name: 'X', qty: 0, total: 3 }] })).toEqual({
      store: 'A',
      date: '2026-12-19',
      items: [{ name: 'X', qty: 1, unitPrice: 3, total: 3 }],
    });
  });
});
