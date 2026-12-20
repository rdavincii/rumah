import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isShareToken, mealTypeAtHour, mealTypeFromTime, newShareToken } from '@/lib/shareShortcut';
import { mealTypeAtHour as appMealTypeAtHour } from '@/lib/food/stockMeals';
import { normalizeRow } from '@/lib/ops';

// Pure Shortcut helpers straight out of the Apps Script file (top level has no runtime deps).
const src = readFileSync(resolve(__dirname, '../../apps-script/Code.gs'), 'utf8');
type Row = Record<string, unknown>;
const gs = new Function(
  `${src}; return { mealTypeFromTime_, mealTypeAtHour_, tsFromTime_, cleanBase64_, parseShareScan_, shareMealRow_, shareReply_, SHARE_TOKEN_RE, HEADERS, BOOLEAN };`,
)() as {
  mealTypeFromTime_: (time: unknown, fallbackHour?: number) => string;
  mealTypeAtHour_: (h: number) => string;
  tsFromTime_: (time: unknown, now: number) => number;
  cleanBase64_: (s: unknown) => string;
  parseShareScan_: (v: unknown) => { kind: string; mealName: string; items: Row[] };
  shareMealRow_: (scan: unknown, ctx: Row) => Row;
  shareReply_: (row: Row, scan: unknown) => string;
  SHARE_TOKEN_RE: RegExp;
  HEADERS: Record<string, string[]>;
  BOOLEAN: string[];
};

describe('meal type from the Shortcut time', () => {
  it('splits the day like the app', () => {
    for (let h = 0; h < 24; h++) {
      expect(mealTypeAtHour(h)).toBe(appMealTypeAtHour(h));
      expect(gs.mealTypeAtHour_(h)).toBe(appMealTypeAtHour(h));
    }
  });

  const cases: [string | undefined, number | undefined, string][] = [
    ['2026-12-20T08:15:00+08:00', undefined, 'Breakfast'],
    ['2026-12-20T10:59:59+08:00', undefined, 'Breakfast'],
    ['2026-12-20T11:00:00+08:00', undefined, 'Lunch'],
    ['2026-12-20T13:05:00+08:00', 3, 'Lunch'],
    ['2026-12-20T16:30:00+08:00', undefined, 'Snack'],
    ['2026-12-20T20:00:00+08:00', undefined, 'Dinner'],
    ['2026-12-20T23:40:00Z', undefined, 'Dinner'],
    ['20 Dec 2026 at 1:05 PM', undefined, 'Lunch'],
    ['20 Dec 2026 at 8:30 pm', undefined, 'Dinner'],
    ['20 Dec 2026 at 12:10 AM', undefined, 'Breakfast'],
    ['20 Dec 2026 at 7:45 am', undefined, 'Breakfast'],
    ['19:30', undefined, 'Snack'],
    ['', 21, 'Dinner'],
    [undefined, 9, 'Breakfast'],
    ['tomorrow', 14, 'Lunch'],
    ['99:99', 17, 'Snack'],
    [undefined, undefined, 'Lunch'],
  ];
  it.each(cases)('%s (fallback %s) -> %s, same in the app and Code.gs', (time, fb, want) => {
    expect(mealTypeFromTime(time, fb)).toBe(want);
    expect(gs.mealTypeFromTime_(time, fb)).toBe(want);
  });
});

describe('share token', () => {
  it('is 32 URL-safe chars that Code.gs accepts', () => {
    const t = newShareToken();
    expect(t).toHaveLength(32);
    expect(isShareToken(t)).toBe(true);
    expect(gs.SHARE_TOKEN_RE.test(t)).toBe(true);
    expect(newShareToken()).not.toBe(t);
  });
  it('uses every byte', () => {
    expect(newShareToken((n) => new Uint8Array(n).fill(0))).toBe('A'.repeat(32));
    expect(newShareToken((n) => new Uint8Array(n).fill(255))).toBe('_'.repeat(32));
  });
  it('rejects short or odd tokens', () => {
    for (const bad of ['', 'abc', 'a'.repeat(23), 'has space in it 1234567890', 'x'.repeat(129)]) {
      expect(isShareToken(bad)).toBe(false);
      expect(gs.SHARE_TOKEN_RE.test(bad)).toBe(false);
    }
  });
});

describe('Code.gs shareMeal helpers', () => {
  const ctx = { id: 'm1', memberId: 'u1', ts: 1_766_000_000_000, mealType: 'Lunch', photoUrl: 'https://drive.google.com/thumbnail?id=x&sz=w800' };

  it('cleans base64 from Shortcuts', () => {
    expect(gs.cleanBase64_('data:image/jpeg;base64,AAAA\nBBBB\r\nCC==')).toBe('AAAABBBBCC==');
    expect(gs.cleanBase64_(undefined)).toBe('');
  });

  it('uses the sent time only when it is recent', () => {
    const now = Date.parse('2026-12-20T12:00:00+08:00');
    expect(gs.tsFromTime_('2026-12-20T08:00:00+08:00', now)).toBe(Date.parse('2026-12-20T08:00:00+08:00'));
    expect(gs.tsFromTime_('2020-01-01T08:00:00Z', now)).toBe(now);
    expect(gs.tsFromTime_('nonsense', now)).toBe(now);
    expect(gs.tsFromTime_('', now)).toBe(now);
  });

  it('builds a needs-review meal with totals from the AI items', () => {
    const scan = gs.parseShareScan_({
      kind: 'meal',
      mealName: 'Nasi lemak ayam goreng',
      items: [
        { name: 'Nasi lemak rice with sambal', kcal: 420.4, proteinG: 8.04, carbsG: 60, fatG: 15 },
        { name: 'Fried chicken', kcal: 220, proteinG: 20, carbsG: 5, fatG: 13.33 },
        { name: 'fried chicken', kcal: 999 },
        { name: '', kcal: 10 },
      ],
    });
    expect(scan.items).toHaveLength(2);
    const row = gs.shareMealRow_(scan, ctx);
    expect(row).toMatchObject({
      id: 'm1', memberId: 'u1', mealType: 'Lunch', foodName: 'Nasi lemak ayam goreng', kcal: 640, proteinG: 28, carbsG: 65, fatG: 28.3,
      nutritionSource: 'ai', confidence: 'low', source: 'shortcut', needsReview: true, photoUrl: ctx.photoUrl, quantity: 1, unit: 'serving',
    });
    expect(row.components).toHaveLength(2);
    expect(gs.shareReply_(row, scan)).toBe('Logged Nasi lemak ayam goreng, 640 kcal');
  });

  it('still logs the photo when the AI fails or sees no food', () => {
    const failed = gs.shareMealRow_(null, ctx);
    expect(failed).toMatchObject({ foodName: 'Meal photo', needsReview: true, nutritionSource: 'unknown', confidence: 'none', photoUrl: ctx.photoUrl });
    expect(failed.kcal).toBeUndefined();
    expect(gs.shareReply_(failed, null)).toMatch(/^Photo saved/);

    const none = gs.parseShareScan_({ kind: 'none', items: [] });
    expect(none.kind).toBe('none');
    expect(gs.shareMealRow_(none, { ...ctx, photoUrl: '' }).photoUrl).toBeUndefined();
    expect(gs.shareReply_(gs.shareMealRow_(none, ctx), none)).toMatch(/did not look like food/);

    // "meal" with no usable items is treated as no food.
    expect(gs.parseShareScan_({ kind: 'meal', items: [{ kcal: 5 }] }).kind).toBe('none');
    expect(gs.parseShareScan_('junk').kind).toBe('none');
  });

  it('meal names without calories ask to add them', () => {
    const scan = gs.parseShareScan_({ kind: 'meal', items: [{ name: 'Mystery kuih', kcal: -1 }] });
    const row = gs.shareMealRow_(scan, ctx);
    expect(row.kcal).toBeUndefined();
    expect(row.nutritionSource).toBe('unknown');
    expect(gs.shareReply_(row, scan)).toBe('Logged Mystery kuih. Add the calories in Rumah.');
  });

  it('needsReview is a meals column, stored and read back as a boolean', () => {
    expect(gs.HEADERS.meals).toContain('needsReview');
    expect(gs.BOOLEAN).toContain('needsReview');
    expect(normalizeRow('meals', { id: 'm1', needsReview: true })?.needsReview).toBe(true);
    expect(normalizeRow('meals', { id: 'm1', needsReview: 'FALSE' })?.needsReview).toBe(false);
    expect(normalizeRow('meals', { id: 'm1', needsReview: false })?.needsReview).toBe(false);
  });
});
