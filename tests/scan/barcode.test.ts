import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanCode, codeKey, codeVariants, expandUpcE, isShopCode, ownMatch, sameCode, validCode } from '@/lib/barcode';
import { lookupBarcode } from '@/lib/off';
import { twice, type Reading } from '@/lib/readBarcode';

const MILO = '9556001234568';

describe('barcode numbers', () => {
  it('checks the last digit', () => {
    expect(validCode(MILO)).toBe(true);
    expect(validCode('9556001234567')).toBe(false);
    expect(validCode('96385074')).toBe(true);
    expect(validCode('abc')).toBe(false);
  });
  it('is the same product with or without leading zeros and spaces', () => {
    expect(cleanCode(' 9 556001-234568 ')).toBe(MILO);
    expect(sameCode('0012345678905', '012345678905')).toBe(true);
    expect(sameCode('', '')).toBe(false);
    expect(sameCode(undefined, MILO)).toBe(false);
  });
  it('writes a short American code out in full', () => {
    expect(expandUpcE('04252614')).toBe('042100005264');
    expect(codeVariants('04252614')).toContain('0042100005264');
    expect(expandUpcE('96385074')).toBeNull();
  });
  it('ignores the price inside a code the shop printed itself', () => {
    expect(isShopCode('2012345012349')).toBe(true);
    expect(codeKey('2012345012349')).toBe(codeKey('2012345099999'));
    expect(codeKey('2012345012349')).not.toBe(codeKey('2099999012349'));
  });
  it('finds the pack inside an outer box', () => {
    const box = Array.from({ length: 10 }, (_, d) => `1${MILO.slice(0, 12)}${d}`).find(validCode)!;
    expect(codeVariants(box)).toContain(MILO);
  });
  it('knows the household already has it, the item in use first', () => {
    const items = [{ id: 'old', barcode: MILO, archived: true }, { id: 'now', barcode: `0${MILO}` }];
    expect(ownMatch(MILO, items).item).toMatchObject({ id: 'now' });
    expect(ownMatch(MILO, [items[0]!]).item).toMatchObject({ id: 'old' });
    expect(ownMatch('123', items, [{ barcode: '123' }])).toEqual({ item: undefined, food: { barcode: '123' } });
  });
  it('needs the same reading twice only when the code cannot check itself', () => {
    const r = (code: string, sure: boolean) => ({ code, sure }) as Reading;
    const a = twice();
    expect(a(r(MILO, true))).toMatchObject({ code: MILO });
    const b = twice();
    expect(b(r('ABC', false))).toBeNull();
    expect(b(null)).toBeNull();
    expect(b(r('ABC', false))).toMatchObject({ code: 'ABC' });
  });
});

describe('looking a barcode up', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks all databases at once and remembers the answer', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL) => {
      asked.push(String(u));
      const hit = String(u).includes('openbeautyfacts');
      return new Response(JSON.stringify(hit ? { status: 1, product: { product_name: 'Serum Contoh', brands: 'Contoh' } } : { status: 0 }), { status: 200 });
    }));
    expect(await lookupBarcode(MILO)).toMatchObject({ name: expect.stringContaining('Serum Contoh') });
    expect(asked.length).toBeGreaterThanOrEqual(3);
    asked.length = 0;
    expect(await lookupBarcode(MILO)).toMatchObject({ name: expect.stringContaining('Serum Contoh') });
    expect(asked).toEqual([]);
  });
  it('says not found when nobody knows it, and fails only when nobody could be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 0 }), { status: 200 })));
    expect(await lookupBarcode('9556009999994')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await expect(lookupBarcode('9556001111113')).rejects.toThrow();
  });
  it('does not ask about a code the shop printed itself', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await lookupBarcode('2012345012349')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});
