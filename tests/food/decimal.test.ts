import { describe, expect, it } from 'vitest';
import { cleanDecimalTyping, parseDecimal } from '@/lib/food/decimal';

describe('decimal typing', () => {
  it('accepts a dot or a comma separator', () => {
    expect(parseDecimal('72.5')).toBe(72.5);
    expect(parseDecimal('72,5')).toBe(72.5);
    expect(parseDecimal(' 80 ')).toBe(80);
    expect(parseDecimal('.5')).toBe(0.5);
    expect(parseDecimal('72.')).toBe(72);
  });

  it('rejects anything else', () => {
    for (const s of ['', '.', 'abc', '7.2.5', '-3', '1e3', '72 kg']) expect(parseDecimal(s)).toBeNull();
  });

  it('keeps only digits and one separator while typing', () => {
    expect(cleanDecimalTyping('72,5,1')).toBe('72,51');
    expect(cleanDecimalTyping('7a2.5kg')).toBe('72.5');
    expect(cleanDecimalTyping('')).toBe('');
  });
});
