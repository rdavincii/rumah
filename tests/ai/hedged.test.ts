import { describe, expect, it, vi } from 'vitest';
import { hedged } from '../../src/lib/api';

const later = <T,>(ms: number, v: T, fail = false) =>
  new Promise<T>((res, rej) => setTimeout(() => (fail ? rej(v) : res(v)), ms));

describe('hedged AI calls', () => {
  it('uses the first answer when it is fast, with no backup', async () => {
    vi.useFakeTimers();
    const run = vi.fn((x: Record<string, unknown>) => later(100, x.aiSkip ? 'backup' : 'first'));
    const p = hedged(run, 1000);
    await vi.advanceTimersByTimeAsync(200);
    await expect(p).resolves.toBe('first');
    expect(run).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('starts a backup that skips Gemini when slow, and the backup can win', async () => {
    vi.useFakeTimers();
    const run = vi.fn((x: Record<string, unknown>) => (x.aiSkip ? later(500, 'backup') : later(60_000, 'first')));
    const p = hedged(run, 1000);
    await vi.advanceTimersByTimeAsync(1600);
    await expect(p).resolves.toBe('backup');
    expect(run).toHaveBeenLastCalledWith({ aiSkip: ['Gemini'] });
    vi.useRealTimers();
  });

  it('fails straight away if the first fails before the backup starts', async () => {
    vi.useFakeTimers();
    const run = vi.fn(() => later(100, new Error('nope'), true));
    const p = hedged(run, 1000);
    const check = expect(p).rejects.toThrow('nope');
    await vi.advanceTimersByTimeAsync(200);
    await check;
    expect(run).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('when the backup fails, still waits for the first request', async () => {
    vi.useFakeTimers();
    const run = vi.fn((x: Record<string, unknown>) => (x.aiSkip ? later<string>(100, new Error('b') as unknown as string, true) : later(3000, 'first')));
    const p = hedged(run, 1000);
    await vi.advanceTimersByTimeAsync(3500);
    await expect(p).resolves.toBe('first');
    vi.useRealTimers();
  });
});
