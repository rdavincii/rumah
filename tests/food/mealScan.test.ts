// "No meal found" when there was one: every way that happened, from the AI's answer to the check screen.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLookAgain, parsePhotoScan, scanFoodPhoto } from '@/lib/food/ai';
import { isFlat } from '@/lib/photos';
import { fakeGoogle } from '../fakeGoogle';

const src = readFileSync(resolve(__dirname, '../../apps-script/Code.gs'), 'utf8');
const cfg = { url: 'https://example.test', passcode: 'pass' };
const RICE = { name: 'Nasi lemak rice', servings: 1, unit: 'plate', grams: 250, kcal: 380, proteinG: 8, carbsG: 60, fatG: 12 };
const EGG = { name: 'Fried egg', servings: 1, unit: 'piece', grams: 50, kcal: 90, proteinG: 6, carbsG: 1, fatG: 7 };
const GOOD = { kind: 'meal', mealName: 'Nasi lemak telur', items: [RICE, EGG] };
const names = (s: { items: { name: string }[] }) => s.items.map((i) => i.name);

describe('reading the answer', () => {
  it.each([
    ['another label', { ...GOOD, kind: 'food' }],
    ['a capital letter', { ...GOOD, kind: 'Meal' }],
    ['no label', { mealName: GOOD.mealName, items: GOOD.items }],
    ['"none" with real food under it', { ...GOOD, kind: 'none' }],
    ['another name for the list', { kind: 'meal', mealName: GOOD.mealName, foods: GOOD.items }],
    ['just the list', GOOD.items],
    ['one level too deep', { result: GOOD }],
    ['a list around it', [GOOD]],
  ])('finds the food with %s', (_what, reply) => {
    const s = parsePhotoScan(reply);
    expect(s.kind).toBe('meal');
    expect(names(s)).toEqual(['Nasi lemak rice', 'Fried egg']);
    expect(s.cut).toBeUndefined();
  });

  it('takes the dish when only its name came back, with the calories left open', () => {
    const s = parsePhotoScan({ kind: 'meal', mealName: 'Nasi lemak ayam' });
    expect(s).toMatchObject({ kind: 'meal', items: [{ name: 'Nasi lemak ayam', kcal: null }] });
  });

  it('knows a single loose food as the rest of a cut-off answer', () => {
    expect(parsePhotoScan(RICE)).toMatchObject({ kind: 'meal', cut: true });
  });

  it('still says none when there is nothing, and keeps receipts receipts', () => {
    for (const x of [{ kind: 'none' }, { kind: 'none', mealName: 'none', items: [] }, { kind: 'meal', mealName: 'text', items: [{ name: 'text' }] }, { kind: 'none', items: [{ name: 'Table' }] }, 'sorry', null, 7, []])
      expect(parsePhotoScan(x).kind).toBe('none');
    expect(parsePhotoScan({ kind: 'receipt', items: [RICE] }).kind).toBe('receipt');
    expect(parsePhotoScan({ kind: 'Receipt' }).kind).toBe('receipt');
  });

  it('second look: foods, a receipt, or what it saw instead', () => {
    expect(parseLookAgain({ seen: 'a plate of rice', receipt: false, foods: [RICE] })).toMatchObject({ kind: 'meal' });
    expect(parseLookAgain({ seen: 'a bill', receipt: true, foods: [] }).kind).toBe('receipt');
    expect(parseLookAgain({ seen: 'a cat on a sofa.', receipt: false, foods: [] })).toMatchObject({ kind: 'none', seen: 'a cat on a sofa' });
    expect(parseLookAgain({ seen: 'none', foods: [] }).seen).toBeUndefined();
  });
});

describe('asking the AI', () => {
  type Ask = { prompt: string; aiSkip?: string[]; image?: string };
  let asks: Ask[];
  /** `plan`: per request, after how long which answer comes. */
  const stub = (plan: (a: Ask, n: number) => { ms: number; result?: unknown; error?: string }) =>
    vi.stubGlobal('fetch', (_u: string, o: { body: string }) => {
      const a = JSON.parse(o.body) as Ask;
      asks.push(a);
      const r = plan(a, asks.length);
      return new Promise((ok) => setTimeout(() => ok(new Response(JSON.stringify(r.error ? { ok: false, error: r.error } : { ok: true, result: r.result }))), r.ms));
    });
  const second = (a: Ask) => /food diary/.test(a.prompt);
  beforeEach(() => {
    asks = [];
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const run = async (p: Promise<unknown>) => {
    p.catch(() => {});
    await vi.advanceTimersByTimeAsync(80_000);
    return p;
  };

  it('asks once when the first answer is fine', async () => {
    stub(() => ({ ms: 3000, result: GOOD }));
    expect(await run(scanFoodPhoto(cfg, 'AAAA'))).toMatchObject({ kind: 'meal' });
    expect(asks).toHaveLength(1);
  });

  it('a quick "none" from the backup does not beat the good answer that comes later', async () => {
    stub((a) => (a.aiSkip ? { ms: 1000, result: { kind: 'none' } } : { ms: 14_000, result: GOOD }));
    expect(await run(scanFoodPhoto(cfg, 'AAAA'))).toMatchObject({ kind: 'meal', mealName: 'Nasi lemak telur' });
    expect(asks.some(second)).toBe(false);
  });

  it('looks again with a stronger reader after "none", and says so on the screen', async () => {
    stub((a) => (second(a) ? { ms: 3000, result: { seen: 'rice in a brown paper', receipt: false, foods: [RICE] } } : { ms: 2000, result: { kind: 'none' } }));
    const again = vi.fn();
    expect(await run(scanFoodPhoto(cfg, 'AAAA', 'image/jpeg', undefined, again))).toMatchObject({ kind: 'meal', items: [{ name: 'Nasi lemak rice' }] });
    expect(again).toHaveBeenCalledTimes(1);
    expect(asks[1]!.aiSkip).toEqual(['Gemini Lite']);
    expect(asks[1]!.image).toBe('AAAA');
  });

  it('looks again when the answer was cut off, and keeps the piece if that fails', async () => {
    stub((a) => (second(a) ? { ms: 1000, result: { seen: 'nasi lemak', receipt: false, foods: [RICE, EGG] } } : { ms: 1000, result: RICE }));
    expect(names((await run(scanFoodPhoto(cfg, 'AAAA'))) as never)).toEqual(['Nasi lemak rice', 'Fried egg']);
    stub((a) => (second(a) ? { ms: 1000, error: 'All AIs are busy' } : { ms: 1000, result: RICE }));
    expect(names((await run(scanFoodPhoto(cfg, 'AAAA'))) as never)).toEqual(['Nasi lemak rice']);
  });

  it('asks the quick reader the simpler question when the stronger one is busy', async () => {
    stub((a) => (!second(a) ? { ms: 1000, result: { kind: 'none' } } : a.aiSkip?.includes('Gemini Lite') ? { ms: 1000, error: 'Gemini Flash: busy a moment ago.' } : { ms: 1000, result: { seen: 'rice', receipt: false, foods: [RICE] } }));
    expect(await run(scanFoodPhoto(cfg, 'AAAA'))).toMatchObject({ kind: 'meal' });
    expect(asks.filter(second)).toHaveLength(2);
  });

  it('says busy, not "no food", when the second look could not happen', async () => {
    stub((a) => (second(a) ? { ms: 1000, error: 'All AIs are busy' } : { ms: 1000, result: { kind: 'none' } }));
    await expect(run(scanFoodPhoto(cfg, 'AAAA'))).rejects.toThrow(/busy/);
  });

  it('only says none after two looks, with what it saw', async () => {
    stub((a) => (second(a) ? { ms: 1000, result: { seen: 'a laptop', receipt: false, foods: [] } } : { ms: 1000, result: { kind: 'none' } }));
    expect(await run(scanFoodPhoto(cfg, 'AAAA'))).toMatchObject({ kind: 'none', seen: 'a laptop' });
  });
});

describe('Code.gs', () => {
  const inner = new Function(`${src}; return { parseLoose_, parseShareScan_ };`)() as { parseLoose_: (s: string) => unknown; parseShareScan_: (o: unknown) => { kind: string; items: unknown[] } };

  it('keeps every finished food of a cut-off answer', () => {
    const full = JSON.stringify(GOOD);
    expect(inner.parseLoose_(full.slice(0, -12))).toMatchObject({ kind: 'meal', items: [RICE, { name: 'Fried egg', kcal: 90 }] });
    // Wherever it stops after the first food, that food is there.
    for (let i = full.indexOf('},{') + 1; i < full.length; i++) expect(names(inner.parseLoose_(full.slice(0, i)) as never)[0]).toBe('Nasi lemak rice');
    expect(inner.parseLoose_('```json\n' + full + '\n```')).toEqual(GOOD);
    expect(inner.parseLoose_('Here you go: ' + full + ' Enjoy!')).toEqual(GOOD);
    expect(inner.parseLoose_('{"a":"b, {c}')).toBeNull();
  });

  it('reaches the app whole through a request', () => {
    const g = fakeGoogle(src, () => JSON.stringify(GOOD).slice(0, -12));
    const r = g.app('ai', { prompt: 'look', schema: { type: 'OBJECT', properties: {} }, image: 'AAAA' });
    expect(parsePhotoScan(r.result)).toMatchObject({ kind: 'meal', mealName: 'Nasi lemak telur' });
    expect(parsePhotoScan(r.result).items).toHaveLength(2);
  });

  it('the Shortcut goes by the food too, not by the label', () => {
    expect(inner.parseShareScan_({ ...GOOD, kind: 'Food' })).toMatchObject({ kind: 'meal' });
    expect(inner.parseShareScan_({ kind: 'none', items: [] }).kind).toBe('none');
    expect(inner.parseShareScan_({ kind: 'Receipt', total: 5 }).kind).toBe('receipt');
  });
});

describe('a photo that came out blank', () => {
  const px = (...c: number[][]) => c.flatMap((x) => [...x, 255]);
  it('is told apart from a dark or pale one', () => {
    expect(isFlat(px([255, 255, 255], [255, 255, 255]))).toBe(true);
    expect(isFlat(px([0, 0, 0], [2, 1, 0]))).toBe(true);
    expect(isFlat(px([10, 8, 9], [30, 20, 12]))).toBe(false);
    expect(isFlat([])).toBe(false);
  });
});
