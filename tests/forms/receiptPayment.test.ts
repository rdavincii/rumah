import { describe, expect, it } from 'vitest';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Item, type Tables } from '@/lib/types';
import { planReceiptSave, type ReviewLine } from '@/lib/receiptSave';
import { AI_SETUP_HINT, friendlyAiError, isRetryableAiError } from '@/lib/api';

const item: Item = { id: 'i1', name: 'Gardenia bread', category: 'pantry', unit: 'pcs', qty: 0, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01T00:00:00Z' } as Item;

const lines: ReviewLine[] = [
  { key: 'a', name: 'Gardenia bread', qty: 1, totalSen: 430, kind: 'grocery', itemId: 'i1' },
  { key: 'b', name: 'Dish sponge', qty: 2, totalSen: 380, kind: 'grocery', addNew: true },
  { key: 'c', name: 'Plastic bag', qty: 1, totalSen: 20, kind: 'other' },
  { key: 'd', name: 'Parking', qty: 1, totalSen: 300, kind: 'other' },
];

const run = (paymentMethod?: string) => {
  const base: Tables = { ...emptyTables(), items: [item] };
  const plan = planReceiptSave({
    lines,
    store: 'Lotus',
    date: '2026-12-10',
    memberId: 'm1',
    scope: 'household',
    category: 'Groceries',
    items: base.items,
    shopping: [],
    tz: 'Asia/Kuala_Lumpur',
    now: Date.UTC(2026, 11, 17, 4),
    paymentMethod,
  });
  return applyOps(base, plan.ops);
};

describe('receipt payment method', () => {
  it('stores "Paid with" on every purchase and the one spend', () => {
    const t = run('Maybank card');
    expect(t.purchases).toHaveLength(2);
    expect(t.expenses).toHaveLength(1);
    expect(t.purchases.every((p) => p.paymentMethod === 'Maybank card')).toBe(true);
    expect(t.expenses[0]?.paymentMethod).toBe('Maybank card');
  });

  it('leaves it unset when not chosen', () => {
    const t = run('  ');
    expect(t.purchases.some((p) => p.paymentMethod)).toBe(false);
    expect(t.expenses[0]?.paymentMethod).toBeUndefined();
  });
});

describe('AI scan errors', () => {
  it('spots temporary errors worth retrying', () => {
    expect(isRetryableAiError('The AI took longer than 75 s. Try again, or type it in.')).toBe(true);
    expect(isRetryableAiError('Gemini is overloaded (503)')).toBe(true);
    expect(isRetryableAiError('The model is busy, try again later')).toBe(true);
    expect(isRetryableAiError('Rate limit reached (429)')).toBe(true);
    expect(isRetryableAiError('No GEMINI_API_KEY set')).toBe(false);
    expect(isRetryableAiError('Wrong passcode')).toBe(false);
    expect(isRetryableAiError(undefined)).toBe(false);
  });

  it('gives friendly copy', () => {
    expect(friendlyAiError('Script property GEMINI_API_KEY missing')).toContain(AI_SETUP_HINT);
    expect(AI_SETUP_HINT).toContain('GROQ_API_KEY');
    expect(friendlyAiError('Gemini overloaded (503)')).toMatch(/busy/i);
    expect(friendlyAiError('Wrong passcode')).toBe('Wrong passcode');
    expect(friendlyAiError('', 'Fallback')).toBe('Fallback');
  });
});
