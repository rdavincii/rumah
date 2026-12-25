import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { emptyTables, type Item, type Purchase } from '@/lib/types';
import type { Expense, Meal } from '@/lib/food/types';
import { matchReceiptLine, tidyStore, type ParsedReceipt } from '@/lib/receipt';
import { checkLine } from '@/lib/receiptCheck';
import { receiptMemory } from '@/lib/receiptMemory';
import { buildDraftLines, planReceiptSave, SAME_AS_LAST, toReviewLines, type DraftLine } from '@/lib/receiptSave';
import { knownItems, lineSpots, parseReceiptScan, readReceipt, receiptGap, receiptPrompt, settle } from '@/lib/receiptScan';

const item = (id: string, name: string, over: Partial<Item> = {}) => ({ id, name, category: 'pantry', unit: 'pack', qty: 1, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01', ...over }) as Item;
const milo = item('milo', 'Milo 1kg');
const susu = item('susu', 'Dutch Lady Milk 1L');
const kari = item('kari', 'Maggi kari');
const items = [milo, susu, kari];
let n = 0;
const id = () => `id${++n}`;
const line = (name: string, total: number, over = {}) => ({ name, qty: 1, unitPrice: total, total, ...over });
const receipt = (lines: ParsedReceipt['items'], total?: number): ParsedReceipt => ({ store: 'Contoh Mart', items: lines, total });
const drafts = (r: ParsedReceipt, memory?: Parameters<typeof buildDraftLines>[4]) => buildDraftLines(r, items, [], id, memory);

afterEach(() => vi.restoreAllMocks());

describe('the lines and the printed total', () => {
  it('says what is missing', () => {
    expect(receiptGap(receipt([line('A', 2.1), line('B', 3.2)], 5.3))).toBe(0);
    expect(receiptGap(receipt([line('A', 2.1)], 5.3))).toBe(320);
    expect(receiptGap(receipt([line('A', 2.1)]))).toBeNull();
  });
  it('takes out tax that was already inside the prices, and a discount listed twice', () => {
    expect(settle(receipt([line('A', 10), line('SST', 0.6, { fee: true })], 10)).items.map((l) => l.name)).toEqual(['A']);
    expect(settle(receipt([line('A', 8), line('Less', -2, { discount: true })], 8)).items.map((l) => l.name)).toEqual(['A']);
    const right = receipt([line('A', 10), line('SST', 0.6, { fee: true })], 10.6);
    expect(settle(right)).toBe(right);
    const unknown = receipt([line('A', 10), line('SST', 0.6, { fee: true })], 9);
    expect(settle(unknown).items).toHaveLength(2);
  });
  it('adds a line for one or two sen of rounding', () => {
    const d = drafts(receipt([line('Milo 1kg', 10.02)], 10));
    expect(d.at(-1)).toMatchObject({ name: 'Rounding', amountSen: -2, kind: 'other' });
    expect(drafts(receipt([line('Milo 1kg', 10.02)], 9))).toHaveLength(1);
  });
});

describe('reading the photo', () => {
  const cfg = { url: 'http://x', passcode: '' };
  const img = { data: '', mime: 'image/jpeg' };
  const good = { store: 'Contoh', total: 5, items: [{ raw: 'MILO', name: 'Milo', qty: 1, total: 2 }, { raw: 'SUSU', name: 'Susu', qty: 1, total: 3 }] };
  const bad = { ...good, items: good.items.slice(0, 1) };

  it('reads once when the lines add up', async () => {
    const ai = vi.spyOn(api, 'ai').mockResolvedValue(good);
    const again = vi.fn();
    expect((await readReceipt(cfg, img, items, again)).items).toHaveLength(2);
    expect([ai.mock.calls.length, again.mock.calls.length]).toEqual([1, 0]);
  });
  it('reads again when they do not, and says so', async () => {
    const ai = vi.spyOn(api, 'ai').mockResolvedValueOnce(bad).mockResolvedValueOnce(good);
    const again = vi.fn();
    expect((await readReceipt(cfg, img, items, again)).items).toHaveLength(2);
    expect(again).toHaveBeenCalledOnce();
    expect((ai.mock.calls[1]![1] as { prompt: string }).prompt).toContain('added up to RM 2.00, but the receipt says RM 5.00');
  });
  it('keeps the first reading when the second is no better or fails', async () => {
    vi.spyOn(api, 'ai').mockResolvedValueOnce(bad).mockRejectedValueOnce(new Error('busy'));
    expect((await readReceipt(cfg, img, items)).items).toHaveLength(1);
    vi.spyOn(api, 'ai').mockResolvedValueOnce(bad).mockResolvedValueOnce({ ...good, items: [] });
    expect((await readReceipt(cfg, img, items)).items).toHaveLength(1);
  });
  it('asks the Sheet’s own reader when nothing came back', async () => {
    vi.spyOn(api, 'ai').mockResolvedValue({ items: [] });
    const own = vi.spyOn(api, 'parseReceipt').mockResolvedValue({ ok: true, receipt: receipt([line('A', 1)], 1) });
    expect((await readReceipt(cfg, img, items)).items[0]!.name).toBe('A');
    expect(own).toHaveBeenCalledOnce();
  });
  it('spells out short answers and points at the household’s own items', () => {
    const known = knownItems([...items, item('gone', 'Gone', { archived: true })]);
    expect(known.map((i) => i.id)).toEqual(['susu', 'kari', 'milo']);
    expect(receiptPrompt(known)).toContain('3 Milo 1kg');
    const r = parseReceiptScan({ total: 4, items: [{ raw: 'MLO', name: 'Milo', qty: 1, total: 2, cat: 'G', item: 3 }, { raw: 'TEH', name: 'Teh', qty: 1, total: 2, cat: 'F', item: 99 }] }, known);
    expect(r.items).toMatchObject([{ itemId: 'milo', category: 'Groceries' }, { category: 'Food & Drinks' }]);
    expect(r.items[1]!.itemId).toBeUndefined();
  });
  it('never asks for more than a request may hold', () => {
    const many = Array.from({ length: 500 }, (_, i) => item(`i${i}`, `A rather long name for a thing in the kitchen ${i}`, { brand: 'Some brand name' }));
    expect(receiptPrompt(knownItems(many), { linesSen: 1, totalSen: 2 }).length).toBeLessThan(20_000);
  });
});

describe('where the lines are', () => {
  it('gives each line its own strip across the paper', () => {
    const s = lineSpots([200, 240, undefined, 320], [0, 100, 1000, 900]);
    expect(s[0]).toMatchObject({ x: 0.1, w: 0.8 });
    expect(s[2]).toBeUndefined();
    expect(s[0]!.y + s[0]!.h).toBeLessThan(s[1]!.y);
  });
  it('shows nothing when the heights were made up', () => {
    expect(lineSpots([200, 100, 300, 50], null)).toEqual([undefined, undefined, undefined, undefined]);
    expect(lineSpots([1, 2, 3, 4], null).every((x) => !x)).toBe(true);
    expect(lineSpots([500], null)).toEqual([undefined]);
  });
});

describe('which item a line is', () => {
  it('does not ask when the name says it all, but does for another size', () => {
    expect(matchReceiptLine({ name: 'Milo 1kg' }, items)).toMatchObject({ item: { id: 'milo' }, confirm: false });
    expect(matchReceiptLine({ name: 'Milo 2kg' }, items)).toMatchObject({ item: { id: 'milo' }, confirm: true });
  });
  it('asks when two items fit equally well', () => {
    expect(matchReceiptLine({ name: 'Maggi' }, [kari, item('ayam', 'Maggi ayam')])?.confirm).toBe(true);
  });
  it('believes the reader when the name agrees, and the name when it does not', () => {
    expect(matchReceiptLine({ name: 'Dutch Lady Full Cream Milk 1L', itemId: 'susu' }, items)).toMatchObject({ item: { id: 'susu' }, how: 'reader', confirm: false });
    expect(matchReceiptLine({ name: 'Milo 1kg', itemId: 'kari' }, items)).toMatchObject({ item: { id: 'milo' }, how: 'fuzzy' });
    expect(matchReceiptLine({ name: 'Xyz', itemId: 'kari' }, items)).toMatchObject({ item: { id: 'kari' }, how: 'reader', confirm: true });
  });
  it('goes where it went last time before anything the reader says', () => {
    expect(matchReceiptLine({ name: 'Milo 1kg', itemId: 'milo', beforeId: 'kari' }, items)).toMatchObject({ item: { id: 'kari' }, how: 'learned', confirm: false });
    expect(matchReceiptLine({ name: 'Milo 1kg', beforeId: 'deleted' }, items)).toMatchObject({ item: { id: 'milo' } });
  });
});

describe('which lines are worth a look', () => {
  const bought = [{ id: 'p', itemId: 'milo', qty: 1, unitPrice: 20, total: 20, date: '2026-12-01' }] as Purchase[];
  const l = (over: Partial<DraftLine>) => ({ ...drafts(receipt([line('Milo 1kg', 20)]))[0]!, ...over });
  it('is only the ones with a reason', () => {
    expect(checkLine(l({}), bought)).toBeNull();
    expect(checkLine(l({ confirm: true }), bought)).toEqual({ why: 'match' });
    expect(checkLine(l({ amountSen: 0 }), bought)).toEqual({ why: 'noPrice' });
    expect(checkLine(l({ amountSen: 4000 }), bought)).toEqual({ why: 'price', was: 2000 });
    expect(checkLine(l({ amountSen: 2300 }), bought)).toBeNull();
    expect(checkLine(l({ amountSen: 4000, qty: 2 }), bought)).toBeNull();
    expect(checkLine(l({ unsure: true, how: 'fuzzy' }), bought)).toEqual({ why: 'unread' });
    expect(checkLine(l({ unsure: true, how: 'learned' }), bought)).toBeNull();
    expect(checkLine(l({ confirm: true, unsure: true, checked: true }), bought)).toBeNull();
  });
  it('sees a line whose own numbers do not fit', () => {
    const [d] = drafts(receipt([{ name: 'Maggi kari', qty: 2, unitPrice: 3.5, total: 3.5 }], 3.5));
    expect(checkLine(d!, [])).toEqual({ why: 'sum' });
    expect(d!.odd).toBe(350);
    const [ok] = drafts(receipt([{ name: 'Bawang', qty: 0.52, unitPrice: 5.99, total: 3.11 }], 3.11));
    expect(ok!.odd).toBeUndefined();
  });
});

describe('remembering a receipt', () => {
  const saved = (over: Partial<Expense>): Expense => ({ id: 'e1', memberId: 'me', scope: 'household', ts: 10, item: 'x', category: 'Groceries', merchant: 'Contoh Mart', amountSen: 100, source: 'receipt', lines: [], ...over }) as Expense;
  const teh = { id: 'm1', memberId: 'me', ts: 1, foodName: 'Teh ais', servingLabel: '1 glass', quantity: 1, kcal: 120, proteinG: 2, carbsG: 20, fatG: 3, nutritionSource: 'user', confidence: 'high' } as unknown as Meal;
  const history = {
    expenses: [
      saved({ lines: [{ name: 'Teh ais', raw: 'TEH AIS', qty: 1, totalSen: 300, kind: 'meal', mealId: 'm1' }, { name: 'Majalah', raw: 'MAG 12', qty: 1, totalSen: 500, kind: 'other' }, { name: 'Straw', raw: 'STRAW', qty: 1, totalSen: 200, kind: 'grocery' }, { name: 'Milo', raw: 'MLO AG', qty: 1, totalSen: 200, kind: 'grocery', itemId: 'milo' }], scope: 'personal', paymentMethod: 'Cash', merchant: 'Kedai Biru', receiptId: 'r1' }),
      saved({ id: 'e0', ts: 1, merchant: 'Lain' }),
    ],
    meals: [teh],
    receipts: [{ id: 'r1', store: 'Kedai Biru', storeRead: 'KB ENTERPRISE (M) SDN BHD', date: '2026-12-01', total: 10, itemCount: 3 }] as never[],
  };
  const memory = receiptMemory(history, 'me');

  it('puts each line where it went before', () => {
    const d = drafts(receipt([line('Teh ais', 6, { qty: 2, unitPrice: 3, rawName: 'TEH AIS' }), line('Magazine', 5, { rawName: 'MAG 12' }), line('Straw', 2, { rawName: 'STRAW' }), line('Chocolate malt', 2, { rawName: 'MLO AG' })]), memory);
    expect(d[0]).toMatchObject({ kind: 'meal', on: true, kcal: 240, carbsG: 40, note: SAME_AS_LAST });
    expect(d[1]!.kind).toBe('other');
    expect(d[2]).toMatchObject({ kind: 'grocery', addNew: false, itemId: undefined });
    expect(d[3]).toMatchObject({ kind: 'grocery', itemId: 'milo', confirm: false });
  });
  it('knows the shop by what is printed or by the name the person gave it', () => {
    const want = { name: 'Kedai Biru', scope: 'personal', paymentMethod: 'Cash' };
    expect(memory.store('KB Enterprise')).toMatchObject(want);
    expect(memory.store('kedai biru')).toMatchObject(want);
    expect(memory.store('Unknown')).toBeUndefined();
    expect(memory.store(undefined)).toBeUndefined();
    expect(receiptMemory(history, 'sam').store('Kedai Biru')).toBeUndefined();
  });
  it('is written down when the receipt is saved', () => {
    const d = drafts(receipt([line('Milo 1kg', 20, { rawName: 'MLO 1KG' })], 20));
    const p = planReceiptSave({ lines: toReviewLines(d), store: 'Lotus', storeRead: "LOTUS'S (M)", date: '2026-12-10', tz: 'Asia/Kuala_Lumpur', now: Date.UTC(2026, 11, 17, 4), memberId: 'me', scope: 'household', category: '', items, shopping: emptyTables().shopping, newId: id });
    const rows = JSON.stringify(p.ops);
    expect(rows).toContain('"raw":"MLO 1KG"');
    expect(rows).toContain('"storeRead":"LOTUS\'S (M)"');
  });
  it('tidies the shop’s name', () => {
    expect(tidyStore("LOTUS'S STORES (M) SDN BHD")).toBe("Lotus's Stores");
    expect(tidyStore('99 SPEEDMART S/B (519537-X)')).toMatch(/^99 Speedmart/);
    expect(tidyStore('Jaya Grocer')).toBe('Jaya Grocer');
    expect(tidyStore('AEON CO. (M) BHD', ['Aeon'])).toMatch(/^Aeon/);
    expect(tidyStore(undefined)).toBe('');
  });
});
