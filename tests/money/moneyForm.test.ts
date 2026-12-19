import { describe, expect, it } from 'vitest';
import {
  accountOptions,
  addCat,
  addName,
  amountText,
  canStepNext,
  catOptions,
  cleanAmount,
  dayLabel,
  evalExpression,
  extraPayments,
  isSum,
  normalizePrefs,
  pressKey,
  removeCat,
  removeName,
  renameCat,
  renameName,
  saveName,
  setCatIcon,
  shortPlaceName,
  stepDay,
  timeLabel12,
} from '@/lib/moneyForm';

describe('evalExpression', () => {
  it('adds, subtracts and keeps 2 dp', () => {
    expect(evalExpression('12.50+3')).toBe(15.5);
    expect(evalExpression('10-2.25')).toBe(7.75);
    expect(evalExpression('0.1+0.2')).toBe(0.3);
  });
  it('does × and ÷ before + and −', () => {
    expect(evalExpression('2+3×4')).toBe(14);
    expect(evalExpression('10−6÷3')).toBe(8);
    expect(evalExpression('100÷3')).toBe(33.33);
    expect(evalExpression('4*2.5')).toBe(10);
  });
  it('ignores a trailing operator and spaces', () => {
    expect(evalExpression('12 + ')).toBe(12);
    expect(evalExpression(' 7 ')).toBe(7);
  });
  it('rejects bad input and division by zero', () => {
    expect(evalExpression('')).toBeNull();
    expect(evalExpression('abc')).toBeNull();
    expect(evalExpression('5÷0')).toBeNull();
    expect(evalExpression('1..2')).toBeNull();
    expect(evalExpression('+')).toBeNull();
  });
  it('spots sums', () => {
    expect(isSum('12.50+3')).toBe(true);
    expect(isSum('12.50')).toBe(false);
    expect(isSum('12+')).toBe(false);
  });
});

describe('pressKey', () => {
  const type = (keys: string[]) => keys.reduce(pressKey, '');
  it('builds an expression', () => {
    expect(type(['1', '2', '.', '5', '+', '3'])).toBe('12.5+3');
  });
  it('replaces a repeated operator and blocks a leading one', () => {
    expect(type(['+'])).toBe('');
    expect(type(['5', '+', '×'])).toBe('5×');
  });
  it('allows one dot and 2 dp per number', () => {
    expect(type(['.', '5', '.', '1', '2', '3'])).toBe('0.51');
    expect(type(['1', '.', '5', '+', '.', '2'])).toBe('1.5+0.2');
  });
  it('clears and deletes', () => {
    expect(pressKey('12+3', '⌫')).toBe('12+');
    expect(pressKey('12+3', 'C')).toBe('');
    expect(pressKey('0', '7')).toBe('7');
  });
});

describe('amount text', () => {
  it('cleans typed amounts', () => {
    expect(cleanAmount('12,5')).toBe('12.5');
    expect(cleanAmount('RM 1.234')).toBe('1.23');
    expect(cleanAmount('.5')).toBe('0.5');
    expect(cleanAmount('1.2.3')).toBe('1.23');
  });
  it('formats a result', () => {
    expect(amountText(15.5)).toBe('15.50');
    expect(amountText(12)).toBe('12.00');
    expect(amountText(0)).toBe('');
  });
});

describe('day stepping', () => {
  it('steps across months and years', () => {
    expect(stepDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(stepDay('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('never goes past max', () => {
    expect(stepDay('2026-12-18', 1, '2026-12-18')).toBe('2026-12-18');
    expect(canStepNext('2026-12-18', '2026-12-18')).toBe(false);
    expect(canStepNext('2026-12-17', '2026-12-18')).toBe(true);
    expect(canStepNext('2026-12-17')).toBe(true);
  });
  it('labels days and times', () => {
    expect(dayLabel('2026-12-18', '2026-12-18')).toBe('Today');
    expect(dayLabel('2026-12-17', '2026-12-18')).toBe('Yesterday');
    expect(dayLabel('2026-12-01', '2026-12-18')).toBe('1 Dec 2026');
    expect(timeLabel12('10:29')).toBe('10:29 AM');
    expect(timeLabel12('00:05')).toBe('12:05 AM');
    expect(timeLabel12('13:00')).toBe('1:00 PM');
  });
});

describe('shortPlaceName', () => {
  it('uses the place name and area', () => {
    expect(shortPlaceName({ name: 'Restoran Ali', address: { suburb: 'Bangsar', city: 'Kuala Lumpur' } })).toBe('Restoran Ali, Bangsar');
  });
  it('falls back to road or display name', () => {
    expect(shortPlaceName({ address: { road: 'Jalan Telawi', city: 'Kuala Lumpur' } })).toBe('Jalan Telawi, Kuala Lumpur');
    expect(shortPlaceName({ display_name: 'A, B, C, D' })).toBe('A, B');
    expect(shortPlaceName(null)).toBe('');
  });
});

describe('money prefs', () => {
  const BUILT = ['Food', 'Transport', 'Other'];
  it('normalizes junk', () => {
    expect(normalizePrefs('x').accounts).toEqual([]);
    expect(normalizePrefs({ accounts: ['Maybank', 3, ''], expenseCats: [{ name: 'Pets', icon: 'pet' }, { nope: 1 }] })).toMatchObject({
      accounts: ['Maybank'],
      expenseCats: [{ name: 'Pets', icon: 'pet' }],
    });
  });
  it('lists built-ins, custom then used ones', () => {
    const p = addCat({}, 'expense', 'Pets', 'pet');
    const names = catOptions(BUILT, p, 'expense', ['Gifts', 'food', undefined]).map((c) => c.name);
    expect(names).toEqual(['Food', 'Transport', 'Other', 'Pets', 'Gifts']);
  });
  it('removes and re-adds', () => {
    let p = removeCat({}, 'expense', 'Transport');
    expect(catOptions(BUILT, p, 'expense').map((c) => c.name)).toEqual(['Food', 'Other']);
    p = addCat(p, 'expense', 'transport');
    expect(catOptions(BUILT, p, 'expense').map((c) => c.name)).toEqual(['Food', 'transport', 'Other']);
  });
  it('renames custom and built-in categories', () => {
    let p = addCat({}, 'expense', 'Pets', 'pet');
    p = renameCat(p, 'expense', 'Pets', 'Cats');
    expect(p.expenseCats).toEqual([{ name: 'Cats', icon: 'pet' }]);
    p = renameCat(p, 'expense', 'Food', 'Makan');
    const opts = catOptions(BUILT, p, 'expense', ['Food']);
    expect(opts.map((c) => c.name)).toEqual(['Transport', 'Other', 'Cats', 'Makan']);
  });
  it('a built-in with a new icon keeps its place', () => {
    const p = setCatIcon({}, 'expense', 'Transport', 'car');
    expect(catOptions(BUILT, p, 'expense')[1]).toEqual({ name: 'Transport', icon: 'car', custom: true });
  });
  it('keeps income lists separate', () => {
    const p = addCat({}, 'income', 'Rental');
    expect(catOptions(BUILT, p, 'expense').map((c) => c.name)).not.toContain('Rental');
    expect(catOptions(['Salary'], p, 'income').map((c) => c.name)).toEqual(['Salary', 'Rental']);
  });
  it('builds payment and account chips', () => {
    expect(addName(['Maybank'], 'maybank')).toEqual(['Maybank']);
    expect(extraPayments({ payments: ['GrabPay'] }, ['Cash', 'Debit card', 'grabpay'], 'QR')).toEqual(['GrabPay', 'Debit card']);
    expect(accountOptions({ accounts: ['Maybank'] }, ['TnG', 'maybank', ''], 'CIMB')).toEqual(['Maybank', 'TnG', 'CIMB']);
  });
  it('renames and removes payment / account chips', () => {
    let p = saveName({}, 'accounts', 'Maybank');
    p = saveName(p, 'accounts', 'TnG');
    p = renameName(p, 'accounts', 'Maybank', 'Maybank savings');
    expect(p.accounts).toEqual(['Maybank savings', 'TnG']);
    // The old name stays hidden even though past entries still use it.
    expect(accountOptions(p, ['Maybank'])).toEqual(['Maybank savings', 'TnG']);
    p = removeName(p, 'accounts', 'TnG');
    expect(accountOptions(p, ['TnG'])).toEqual(['Maybank savings']);
    expect(accountOptions(p, ['TnG'], 'TnG')).toEqual(['Maybank savings', 'TnG']);
    p = saveName(p, 'accounts', 'tng');
    expect(accountOptions(p, [])).toEqual(['Maybank savings', 'tng']);
    const q = removeName({ payments: ['GrabPay'] }, 'payments', 'GrabPay');
    expect(extraPayments(q, ['GrabPay', 'Boost'])).toEqual(['Boost']);
    expect(normalizePrefs(q).hiddenPayments).toEqual(['GrabPay']);
  });
});
