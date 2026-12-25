import { describe, expect, it } from 'vitest';
import { DEFAULT_SFX, RANK, parseSfxPrefs, tapSound, voices, wanted, type Sfx } from '@/lib/sfx';

const all = Object.keys(RANK) as Sfx[];

describe('sounds', () => {
  it('are all short and soft', () => {
    for (const s of all) {
      const v = voices(s, 0.5);
      expect(v.length).toBeGreaterThan(0);
      for (const x of v) {
        expect(x.vol).toBeLessThanOrEqual(0.55);
        expect(x.at + x.dur).toBeLessThan(0.6);
      }
    }
    // Typing is by far the quietest.
    expect(Math.max(...voices('key', 0.5).map((v) => v.vol))).toBeLessThan(0.2);
  });
  it('keeps what the person chose and survives rubbish', () => {
    expect(parseSfxPrefs('{"on":false,"vol":"high"}')).toEqual({ on: false, vol: 'high' });
    for (const raw of [null, '', 'x', '{}', 'null', '{"vol":"loud"}', '{"vol":"toString"}']) expect(parseSfxPrefs(raw)).toEqual(DEFAULT_SFX);
  });
  it('does not say the same thing twice', () => {
    expect(wanted('tab', null, 0)).toBe(true);
    // A tick that saves a moment later is one sound; a save on its own is heard.
    expect(wanted('save', 'tick', 300)).toBe(false);
    expect(wanted('save', 'tab', 300)).toBe(true);
    expect(wanted('undo', 'tick', 50)).toBe(true);
    expect(wanted('tab', 'done', 50)).toBe(false);
  });
  it('does not rattle when typing fast', () => {
    expect([wanted('key', 'key', 20), wanted('key', 'key', 60), wanted('key', 'save', 100)]).toEqual([false, true, false]);
  });
  it('knows a switch from its own named sound', () => {
    const el = (attrs: Record<string, string> | null) => ({ closest: () => (attrs ? { getAttribute: (k: string) => attrs[k] ?? null } : null) }) as unknown as Element;
    expect(tapSound(null)).toBeNull();
    expect(tapSound(el(null))).toBeNull();
    expect(tapSound(el({ role: 'switch' }))).toBe('switch');
    expect(tapSound(el({ 'data-sfx': 'water' }))).toBe('water');
    expect(tapSound(el({ 'data-sfx': 'tick', 'aria-checked': 'true' }))).toBe('untick');
    expect(tapSound(el({ 'data-sfx': 'none', role: 'switch' }))).toBeNull();
  });
});
