import { describe, expect, it } from 'vitest';
import { amountFontPx, buildBillRow, countUp, receiptToFill } from '@/pages/money/entryHelpers';
import { EXPENSE_CATEGORIES } from '@/lib/food/types';

const cats = [...EXPENSE_CATEGORIES];

describe('receiptToFill', () => {
  it('fills total, shop, date, category and a short item note', () => {
    const f = receiptToFill(
      {
        store: ' Restoran Ali ',
        date: '2026-12-10',
        total: 18.5,
        items: [
          { name: 'Nasi lemak ayam', qty: 1, unitPrice: 9, total: 9, category: 'Food & Drinks' },
          { name: 'Teh tarik', qty: 2, unitPrice: 2.5, total: 5, category: 'Food & Drinks' },
          { name: 'Roti canai', qty: 1, unitPrice: 2, total: 2, category: 'Food & Drinks' },
          { name: 'Parking', qty: 1, unitPrice: 2.5, total: 2.5, category: 'Transport' },
        ],
      },
      cats,
      '2026-12-18',
    );
    expect(f).toMatchObject({ amount: 18.5, merchant: 'Restoran Ali', date: '2026-12-10', category: 'Food & Drinks' });
    expect(f.note).toBe('Nasi lemak ayam, Teh tarik +2 more');
  });

  it('adds up the lines when there is no printed total and skips future dates', () => {
    const f = receiptToFill({ date: '2027-01-01', items: [{ name: 'Panadol', qty: 1, unitPrice: 8.9, total: 8.9, category: 'Healthcare' }] }, cats, '2026-12-18');
    expect(f.amount).toBe(8.9);
    expect(f.date).toBeUndefined();
    expect(f.note).toBe('Panadol');
    expect(f.category).toBe('Healthcare');
  });

  it('keeps a valid time only', () => {
    expect(receiptToFill({ items: [], time: '13:05' } as never, cats, '2026-12-18').time).toBe('13:05');
    expect(receiptToFill({ items: [], time: '1pm' } as never, cats, '2026-12-18').time).toBeUndefined();
    expect(receiptToFill({ items: [] }, cats, '2026-12-18')).toMatchObject({ amount: 0, merchant: '', note: '' });
  });
});

describe('buildBillRow', () => {
  const base = {
    name: ' TNB ',
    amountSen: 12000,
    category: '',
    merchant: ' Tenaga ',
    paymentMethod: 'Online banking',
    frequency: 'monthly' as const,
    nextDue: '2027-01-31',
    active: true,
    scope: 'household' as const,
    memberId: 'm1',
    notes: ' ',
  };

  it('writes the same fields as the old bill form for a new bill', () => {
    const row = buildBillRow(base, () => 'b1', '2026-12-18T00:00:00.000Z');
    expect(row).toEqual({
      id: 'b1',
      name: 'TNB',
      amountSen: 12000,
      category: 'Bills & Utilities',
      merchant: 'Tenaga',
      paymentMethod: 'Online banking',
      frequency: 'monthly',
      nextDue: '2027-01-31',
      dueDay: 31,
      active: true,
      scope: 'household',
      memberId: 'm1',
      notes: '',
      createdAt: '2026-12-18T00:00:00.000Z',
    });
  });

  it('keeps the id and skips createdAt when editing; paused = inactive', () => {
    const row = buildBillRow({ ...base, id: 'old', active: false }, () => 'nope');
    expect(row.id).toBe('old');
    expect(row.active).toBe(false);
    expect('createdAt' in row).toBe(false);
  });
});

describe('amount display', () => {
  it('shrinks long amounts but never grows past 44 px', () => {
    expect(amountFontPx('0.00')).toBe(44);
    expect(amountFontPx('12')).toBe(44);
    expect(amountFontPx('1234.56')).toBeLessThan(44);
    expect(amountFontPx('99999999.99')).toBeGreaterThanOrEqual(20);
  });

  it('counts up with easing and lands on the target', () => {
    expect(countUp(18.5, 0)).toBe(0);
    expect(countUp(18.5, 0.5)).toBeGreaterThan(9.25);
    expect(countUp(18.5, 1)).toBe(18.5);
  });
});
