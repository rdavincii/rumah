import { describe, expect, it } from 'vitest';
import { normalizePick, pickerLabel, time12 } from '@/components/ui';

describe('time12', () => {
  it('formats 24h time as 12h', () => {
    expect(time12('00:05')).toBe('12:05 AM');
    expect(time12('12:00')).toBe('12:00 PM');
    expect(time12('18:58')).toBe('6:58 PM');
  });
  it('passes junk through', () => {
    expect(time12('soon')).toBe('soon');
  });
});

describe('pickerLabel', () => {
  it('labels each mode', () => {
    expect(pickerLabel('date', '2026-12-18', '2026-12-18')).toBe('Today');
    expect(pickerLabel('time', '18:58')).toBe('6:58 PM');
    expect(pickerLabel('datetime', '2026-12-18T18:58', '2026-12-18')).toBe('Today, 6:58 PM');
  });
  it('is empty for an empty value', () => {
    expect(pickerLabel('date', '')).toBe('');
  });
});

describe('normalizePick', () => {
  it('keeps the old value when cleared and not clearable', () => {
    expect(normalizePick('time', '')).toBeNull();
    expect(normalizePick('time', '', { clearable: true })).toBe('');
  });
  it('drops seconds', () => {
    expect(normalizePick('time', '07:30:15')).toBe('07:30');
    expect(normalizePick('datetime', '2026-12-18T07:30:15')).toBe('2026-12-18T07:30');
  });
  it('clamps to min and max', () => {
    expect(normalizePick('date', '2026-01-01', { min: '2026-12-18' })).toBe('2026-12-18');
    expect(normalizePick('datetime', '2027-01-01T10:00', { max: '2026-12-18T23:59' })).toBe('2026-12-18T23:59');
  });
  it('rejects junk', () => {
    expect(normalizePick('date', 'tomorrow')).toBeNull();
  });
});
