import { describe, expect, it } from 'vitest';
import { LONG_LIST, defaultOpen, readSavedOpen, readSectionOpen, sectionKey, writeSectionOpen } from '@/lib/collapse';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

describe('collapsible sections', () => {
  it('opens short lists and collapses long ones by default', () => {
    expect(defaultOpen(0)).toBe(true);
    expect(defaultOpen(LONG_LIST)).toBe(true);
    expect(defaultOpen(LONG_LIST + 1)).toBe(false);
  });

  it('remembers the choice per section', () => {
    const s = memStore();
    expect(readSavedOpen('settings.locations', s)).toBeNull();
    expect(readSectionOpen('settings.locations', 12, s)).toBe(false);
    writeSectionOpen('settings.locations', true, s);
    expect(s.m.get(sectionKey('settings.locations'))).toBe('1');
    expect(readSectionOpen('settings.locations', 12, s)).toBe(true);
    writeSectionOpen('settings.household', false, s);
    expect(readSectionOpen('settings.household', 2, s)).toBe(false);
    expect(readSectionOpen('settings.personal', 4, s)).toBe(true);
  });

  it('falls back to the default when storage is blocked', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readSectionOpen('x', 2, broken)).toBe(true);
    expect(() => writeSectionOpen('x', false, broken)).not.toThrow();
  });
});
