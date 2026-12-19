import { describe, expect, it } from 'vitest';
import { formatAmount, formatAxisPrice, formatPrice, formatPriceInput, formatSen, settlePriceText } from '@/lib/price';
import { rm } from '@/lib/format';
import { formatRM } from '@/lib/food/money';
import { amountText } from '@/lib/moneyForm';

describe('shared price formatter', () => {
  it('always shows exactly two decimals', () => {
    expect(formatPrice(3.6)).toBe('RM 3.60');
    expect(formatPrice(4)).toBe('RM 4.00');
    expect(formatPrice(0)).toBe('RM 0.00');
    expect(formatPrice(12.345)).toBe('RM 12.35');
    expect(formatPrice(1.005)).toBe('RM 1.01');
    expect(formatPrice(1234567.8)).toBe('RM 1,234,567.80');
  });

  it('handles negatives, blanks and junk', () => {
    expect(formatPrice(-12)).toBe('-RM 12.00');
    expect(formatPrice(-0.001)).toBe('RM 0.00');
    expect(formatPrice(undefined)).toBe('RM 0.00');
    expect(formatPrice(null)).toBe('RM 0.00');
    expect(formatPrice(Number.NaN)).toBe('RM 0.00');
    expect(formatPrice(3.6, { symbol: false })).toBe('3.60');
    expect(formatAmount(1000)).toBe('1,000.00');
  });

  it('formats sen the same way', () => {
    expect(formatSen(350)).toBe('RM 3.50');
    expect(formatSen(400)).toBe('RM 4.00');
    expect(formatSen(-1250)).toBe('-RM 12.50');
    expect(formatSen(123456, { symbol: false })).toBe('1,234.56');
  });

  it('keeps the older helpers in line with it', () => {
    expect(rm(3.6)).toBe(formatPrice(3.6));
    expect(formatRM(360)).toBe('RM 3.60');
    expect(formatRM(500)).toBe('RM 5.00');
  });

  it('formats price inputs to two decimals without symbol or grouping', () => {
    expect(formatPriceInput(3.6)).toBe('3.60');
    expect(formatPriceInput(4)).toBe('4.00');
    expect(formatPriceInput(1234.5)).toBe('1234.50');
    expect(formatPriceInput(undefined)).toBe('');
    expect(formatPriceInput(Number.NaN)).toBe('');
    expect(amountText(12)).toBe('12.00');
  });

  it('settles typed price text on blur', () => {
    expect(settlePriceText('3.6')).toBe('3.60');
    expect(settlePriceText('RM 4')).toBe('4.00');
    expect(settlePriceText('1,200.5')).toBe('1200.50');
    expect(settlePriceText('12,5')).toBe('12.50');
    expect(settlePriceText('')).toBe('');
    expect(settlePriceText('abc')).toBe('abc');
    expect(settlePriceText('1.2.3')).toBe('1.2.3');
  });

  it('keeps chart axis labels deliberately short', () => {
    expect(formatAxisPrice(50)).toBe('50');
    expect(formatAxisPrice(1200)).toBe('1.2k');
    expect(formatAxisPrice(2000)).toBe('2k');
    expect(formatAxisPrice(2.5)).toBe('2.50');
  });
});
