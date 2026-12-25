// Two tabs of Rumah open on one device: one queue on disk (the real IndexedDB code), two stores.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { idbPersistence } from '@/lib/db';
import { Store, type Config, type Lock, type Persistence, type Remote } from '@/lib/store';
import { ApiError } from '@/lib/api';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Op } from '@/lib/types';

const cfg = { mode: 'sheets', url: 'https://x', passcode: 'p', bufferDays: 2 } as Config;
const disk: Persistence = { ...idbPersistence, loadConfig: () => cfg, saveConfig() {} };

/** A Sheet running the OLD script: it does not skip repeats, so a double send shows up as a wrong total. */
function sheet() {
  let server = applyOps(emptyTables(), [
    { t: 'upsert', table: 'items', row: { id: 'milo', name: 'Milo', category: 'pantry', unit: 'pack', qty: 10, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01' } },
  ]);
  let now = 1000;
  const s = {
    offline: false,
    pushed: [] as Op[],
    async pull() {
      if (s.offline) throw new ApiError('no signal', 'network');
      return { tables: structuredClone(server) as never, now: (now += 1000), full: true };
    },
    async push(_c: unknown, ops: Op[]) {
      if (s.offline) throw new ApiError('no signal', 'network');
      await new Promise((r) => setTimeout(r, 5));
      s.pushed.push(...ops);
      server = applyOps(server, ops);
      return s.pull();
    },
    qty: () => server.items[0]!.qty,
  };
  return s satisfies Remote & Record<string, unknown>;
}

function oneAtATime(): Lock {
  let tail: Promise<unknown> = Promise.resolve();
  return (job) => {
    const run = tail.then(job, job);
    tail = run.catch(() => undefined);
    return run;
  };
}

const use = (n: number): Op => ({ t: 'inc', table: 'items', id: 'milo', field: 'qty', delta: -n });
const settle = () => new Promise((r) => setTimeout(r, 30));
const opts = (lock?: Lock) => ({ flushDelayMs: 60_000, retryMs: 60_000, lock });

describe('two open tabs', () => {
  beforeEach(() => idbPersistence.clear());

  it('keeps both tabs’ unsent changes on disk', async () => {
    const s = sheet();
    const a = new Store(disk, s, opts());
    const b = new Store(disk, s, opts());
    await a.init();
    await a.sync();
    await b.init();
    await b.sync();
    s.offline = true;
    a.commit([use(1)]);
    b.commit([use(2)]);
    await settle();
    expect((await idbPersistence.load()).queue).toHaveLength(2);
    // Both tabs closed without a signal: the next launch sends both.
    s.offline = false;
    const c = new Store(disk, s, opts());
    await c.init();
    await c.sync();
    expect(s.qty()).toBe(7);
    expect((await idbPersistence.load()).queue).toEqual([]);
  });

  it('sends each change once when both tabs sync, even with a script that does not skip repeats', async () => {
    const s = sheet();
    const lock = oneAtATime();
    const a = new Store(disk, s, opts(lock));
    const b = new Store(disk, s, opts(lock));
    await a.init();
    await b.init();
    await Promise.all([a.sync(), b.sync()]);
    a.commit([use(1)]);
    b.commit([use(2)]);
    await settle();
    await Promise.all([a.sync(), b.sync()]);
    await a.sync();
    expect(s.pushed).toHaveLength(2);
    expect(s.qty()).toBe(7);
    for (const t of [a, b]) {
      expect(t.getState().queue).toEqual([]);
      expect(t.getState().tables.items[0]!.qty).toBe(7);
    }
    expect((await idbPersistence.load()).queue).toEqual([]);
  });

  it('a save in one tab does not bring back a change the other tab already sent', async () => {
    const s = sheet();
    const lock = oneAtATime();
    const a = new Store(disk, s, opts(lock));
    const b = new Store(disk, s, opts(lock));
    await a.init();
    await a.sync();
    a.commit([use(1)]);
    await settle();
    await b.init(); // loads the unsent change and sends it
    await b.sync();
    expect(s.qty()).toBe(9);
    a.commit([use(1)]);
    await settle();
    expect((await idbPersistence.load()).queue).toHaveLength(1);
    await a.sync();
    expect(s.qty()).toBe(8);
    expect(a.getState().tables.items[0]!.qty).toBe(8);
  });

  it('a change made while a batch is being sent is not lost', async () => {
    const s = sheet();
    const a = new Store(disk, s, opts(oneAtATime()));
    await a.init();
    await a.sync();
    a.commit([use(1)]);
    const p = a.sync();
    await new Promise((r) => setTimeout(r, 2));
    a.commit([use(3)]);
    await p;
    await a.sync();
    expect(s.qty()).toBe(6);
    expect(a.getState().queue).toEqual([]);
  });
});
