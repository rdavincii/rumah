// Data safety of the store: change ids, saving after each confirmed batch, storage failures,
// and not redrawing when the Sheet sends back what this phone already has.
import { describe, expect, it } from 'vitest';
import { Store, type Config, type Persistence, type Remote, type Saved } from '@/lib/store';
import { ApiError } from '@/lib/api';
import { applyOps, shareTables } from '@/lib/ops';
import { emptyTables, type Op, type Tables } from '@/lib/types';

function persistence(over: Partial<Persistence> = {}, initial: Saved = {}) {
  const log: string[] = [];
  const disk: { base?: Tables; queue?: Op[] } = {};
  const p: Persistence = {
    async load() {
      return structuredClone(initial);
    },
    async save(d) {
      log.push('full');
      disk.base = d.base;
      disk.queue = d.queue;
    },
    async saveQueue(q) {
      log.push('queue');
      disk.queue = q;
    },
    async clear() {},
    loadConfig: () => ({ mode: 'sheets', url: 'https://x', passcode: 'p', bufferDays: 2 }) as Config,
    saveConfig() {},
    ...over,
  };
  return { p, log, disk };
}

/** A tiny Sheet: applies pushed ops, skipping ids it has seen (like the new Code.gs). */
function remote() {
  let server = emptyTables();
  let now = 1_000;
  const seen = new Set<string>();
  const r = {
    failPushAt: -1,
    pushes: [] as Op[][],
    async pull() {
      return { tables: structuredClone(server) as never, now: (now += 1000), full: true };
    },
    async push(_c: unknown, ops: Op[]) {
      if (r.pushes.length === r.failPushAt) throw new ApiError('boom', 'server');
      r.pushes.push(ops);
      const fresh = ops.filter((o) => !o.oid || !seen.has(o.oid));
      fresh.forEach((o) => o.oid && seen.add(o.oid));
      server = applyOps(server, fresh);
      return { tables: structuredClone(server) as never, now: (now += 1000), full: true };
    },
    get server() {
      return server;
    },
  };
  return r satisfies Remote & Record<string, unknown>;
}

const member = (id: string): Op => ({ t: 'upsert', table: 'members', row: { id, name: id, color: '#000' } });
const item = (id: string, qty: number): Op => ({
  t: 'upsert',
  table: 'items',
  row: { id, name: id, category: 'pantry', unit: 'pack', qty, lowThreshold: 0, useStep: 1, createdAt: '2026-01-01' },
});
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('store safety', () => {
  it('gives every queued change its own id, also when the same op object is committed twice', async () => {
    const { p } = persistence();
    const s = new Store(p, remote(), { flushDelayMs: 60_000 });
    await s.init();
    const op = member('a');
    s.commit([op]);
    s.commit([op]);
    const ids = s.getState().queue.map((o) => o.oid);
    expect(ids.every((id) => typeof id === 'string' && id.length > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(op.oid).toBeUndefined(); // the caller's op is not touched
  });

  it('a batch sent twice changes stock only once', async () => {
    const { p } = persistence();
    const r = remote();
    const s = new Store(p, r, { flushDelayMs: 60_000 });
    await s.init();
    s.commit([item('rice', 5)]);
    await s.sync();
    s.commit([{ t: 'inc', table: 'items', id: 'rice', field: 'qty', delta: -1 }]);
    const sent = s.getState().queue;
    await r.push({}, sent); // reached the Sheet, but the reply was lost
    await s.sync(); // so the phone sends it again
    expect(r.server.items[0]!.qty).toBe(4);
    expect(s.getState().tables.items[0]!.qty).toBe(4);
  });

  it('writes only the queue for a change once the confirmed data is on disk', async () => {
    const { p, log, disk } = persistence();
    const s = new Store(p, remote(), { flushDelayMs: 60_000 });
    await s.init();
    await s.sync();
    log.length = 0;
    s.commit([member('a')]);
    await flush();
    expect(log).toEqual(['queue']);
    expect(disk.queue).toHaveLength(1);
    expect(disk.base!.members).toHaveLength(0); // unsent changes stay out of the confirmed data
  });

  it('writes a confirmed batch down before the next one, so it is not sent again after a failure', async () => {
    const { p, disk } = persistence();
    const r = remote();
    const s = new Store(p, r, { flushDelayMs: 60_000, retryMs: 60_000_000 });
    await s.init();
    await s.sync();
    s.commit(Array.from({ length: 450 }, (_, i) => member(`m${i}`)));
    r.failPushAt = r.pushes.length + 1; // the second batch fails
    await s.sync();
    expect(s.getState().sync.status).toBe('error');
    expect(s.getState().queue).toHaveLength(50);
    expect(disk.queue).toHaveLength(50);
    expect(disk.base!.members).toHaveLength(400);
    expect(s.getState().tables.members).toHaveLength(450); // confirmed + still waiting
  });

  it('reports a device that cannot store data instead of failing silently', async () => {
    const { p } = persistence({
      async save() {
        throw new Error('QuotaExceededError');
      },
      saveQueue: undefined,
    });
    const s = new Store(p, remote(), { flushDelayMs: 60_000 });
    await s.init();
    s.commit([member('a')]);
    await flush();
    expect(s.getState().storageError).toMatch(/could not save/i);
    expect(s.getState().tables.members).toHaveLength(1); // the change is still on screen
  });

  it('still starts when storage cannot be opened', async () => {
    const { p } = persistence({
      async load() {
        throw new Error('blocked');
      },
    });
    const s = new Store(p, remote(), { flushDelayMs: 60_000 });
    await s.init();
    expect(s.getState().ready).toBe(true);
    expect(s.getState().storageError).toBeTruthy();
  });

  it('keeps the same rows when a sync brings back nothing new', async () => {
    const { p } = persistence();
    const s = new Store(p, remote(), { flushDelayMs: 60_000 });
    await s.init();
    s.commit([member('a'), item('rice', 2)]);
    await s.sync();
    const before = s.getState().tables;
    await s.sync();
    const after = s.getState().tables;
    expect(after.members).toBe(before.members);
    expect(after.items[0]).toBe(before.items[0]);
  });
});

describe('applyOps', () => {
  it('drops a patch for an item that no longer exists instead of creating a half-empty row', () => {
    const t = applyOps(emptyTables(), [{ t: 'upsert', table: 'items', row: { id: 'gone', imageUrl: 'https://x/y.jpg' } }]);
    expect(t.items).toHaveLength(0);
    const t2 = applyOps(emptyTables(), [item('new', 1)]);
    expect(t2.items).toHaveLength(1);
  });
});

describe('shareTables', () => {
  it('reuses unchanged rows and arrays, and takes the new ones that differ', () => {
    const a = applyOps(emptyTables(), [member('a'), member('b')]);
    const same = structuredClone(a);
    expect(shareTables(a, same)).toBe(a);
    const changed = applyOps(structuredClone(a), [{ t: 'upsert', table: 'members', row: { id: 'b', name: 'B2' } }]);
    const out = shareTables(a, changed);
    expect(out.members[0]).toBe(a.members[0]);
    expect(out.members[1]!.name).toBe('B2');
    expect(out.items).toBe(a.items);
  });
});
