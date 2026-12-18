import { describe, expect, it } from 'vitest';
import { defaultPortion, isAutoPortion, portionForUnit } from '@/lib/portionDefaults';

describe('defaultPortion', () => {
  it('maps common units to the portion people count in', () => {
    expect(defaultPortion('bottle')).toBe('pump');
    expect(defaultPortion('loaf')).toBe('slice');
    expect(defaultPortion('tube')).toBe('squeeze');
    expect(defaultPortion('jar')).toBe('scoop');
    expect(defaultPortion('pack')).toBe('piece');
    expect(defaultPortion('box')).toBe('piece');
    expect(defaultPortion('bag')).toBe('piece');
    expect(defaultPortion('can')).toBe('serving');
    expect(defaultPortion('stick')).toBe('use');
    expect(defaultPortion('carton')).toBe('glass');
    expect(defaultPortion('bar')).toBe('use');
    expect(defaultPortion('sachet')).toBe('use');
    expect(defaultPortion('roll')).toBe('sheet');
    expect(defaultPortion('tablet strip')).toBe('tablet');
  });

  it('ignores case, spacing and plurals', () => {
    expect(defaultPortion(' Bottles ')).toBe('pump');
    expect(defaultPortion('Tablet  Strip')).toBe('tablet');
    expect(defaultPortion('boxes')).toBe('piece');
  });

  it('returns empty for units with no natural portion', () => {
    expect(defaultPortion('kg')).toBe('');
    expect(defaultPortion('pcs')).toBe('');
    expect(defaultPortion('')).toBe('');
    expect(defaultPortion(undefined)).toBe('');
  });
});

describe('isAutoPortion', () => {
  it('treats empty or default names as automatic', () => {
    expect(isAutoPortion('', 'bottle')).toBe(true);
    expect(isAutoPortion(undefined, 'bottle')).toBe(true);
    expect(isAutoPortion('pump', 'bottle')).toBe(true);
    expect(isAutoPortion('pumps', 'bottle')).toBe(true);
  });

  it('treats any other saved name as picked by hand', () => {
    expect(isAutoPortion('scoop', 'bottle')).toBe(false);
    expect(isAutoPortion('capsule', 'kg')).toBe(false);
  });
});

describe('portionForUnit', () => {
  it('follows the unit while untouched', () => {
    expect(portionForUnit('loaf', 'pump', false)).toBe('slice');
    expect(portionForUnit('kg', 'pump', false)).toBe('');
  });

  it('keeps a hand-picked name', () => {
    expect(portionForUnit('loaf', 'capsule', true)).toBe('capsule');
  });
});
