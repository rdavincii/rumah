import { describe, expect, it } from 'vitest';
import { Store, type Config, type Persistence, type Remote } from '@/lib/store';
import { ApiError } from '@/lib/api';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Op } from '@/lib/types';

type SavedData = Parameters<Persistence['save']>[0];

function memoryPersistence(config: Partial<Config>, initial: Awaited<ReturnType<Persistence['load']>> = {}): Persistence & { saved?: SavedData } {
  const p: Persistence & { saved?: SavedData } = {
    async load() {
      return structuredClone(initial);
    },
    async save(data) {
      p.saved = data;
    },
    async clear() {},
    loadConfig: () => ({ mode: 'sheets', url: 'https://x', passcode: 'p', bufferDays: 2, ...config }),
    saveConfig() {},
  };
  return p;
}

/**
 * Fake Apps Script: keeps its own tables, applies pushed ops, can be told to fail.
 * Like Code.gs it stamps changed rows and remembers deletes, so `since` pulls
 * return only what changed.
 */
function fakeRemote() {
  let server = emptyTables();
  let clock = 1_000_000;
  const stamps = new Map<string, number>();
  const deleted: { table: string; id: string; _u: number }[] = [];
  const reply = (since?: number) => {
    const now = (clock += 100_000);
    if (since === undefined) return { tables: structuredClone(server) as never, now, full: true, deleted: [] };
    const tables: Record<string, unknown[]> = {};
    for (const [t, rows] of Object.entries(server)) {
      tables[t] = (rows as { id: string }[]).filter((row) => (stamps.get(`${t}:${row.id}`) ?? 0) > since).map((row) => structuredClone(row));
    }
    return { tables: tables as never, now, full: false, deleted: deleted.filter((d) => d._u > since) };
  };
  const r = {
    fail: null as ApiError | null,
    pushes: [] as Op[][],
    sinces: [] as (number | undefined)[],
    gate: null as Promise<void> | null,
    async pull(_cfg: unknown, since?: number) {
      if (r.fail) throw r.fail;
      r.sinces.push(since);
      return reply(since);
    },
    async push(_cfg: unknown, ops: Op[], since?: number) {
      if (r.gate) await r.gate;
      if (r.fail) throw r.fail;
      r.pushes.push(ops);
      r.sinces.push(since);
      clock += 100_000;
      for (const op of ops) {
        const id = op.t === 'upsert' ? op.row.id : op.id;
        if (op.t === 'delete') deleted.push({ table: op.table, id, _u: clock });
        else stamps.set(`${op.table}:${id}`, clock);
      }
      server = applyOps(server, ops);
      return reply(since);
    },
    get server() {
      return server;
    },
  };
  return r satisfies Remote & Record<string, unknown>;
}

const add = (id: string): Op => ({ t: 'upsert', table: 'members', row: { id, name: id, color: '#000' } });

describe('Store', () => {
  it('queues ops in sheets mode and drains them on sync', async () => {
    const remote = fakeRemote();
    const s = new Store(memoryPersistence({}), remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    s.commit([add('a'), add('b')]);
    expect(s.getState().tables.members).toHaveLength(2);
    expect(s.getState().queue).toHaveLength(2);
    await s.sync();
    expect(s.getState().queue).toHaveLength(0);
    expect(remote.server.members).toHaveLength(2);
    expect(s.getState().sync.status).toBe('idle');
  });

  it('keeps the queue when offline and marks status', async () => {
    const remote = fakeRemote();
    remote.fail = new ApiError('offline', 'network');
    const s = new Store(memoryPersistence({}), remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    s.commit([add('a')]);
    await s.sync();
    expect(s.getState().sync.status).toBe('offline');
    expect(s.getState().queue).toHaveLength(1);
    expect(s.getState().tables.members).toHaveLength(1);
    remote.fail = null;
    await s.sync();
    expect(s.getState().queue).toHaveLength(0);
    expect(remote.server.members).toHaveLength(1);
  });

  it('preserves ops committed while a push is in flight', async () => {
    const remote = fakeRemote();
    let release!: () => void;
    remote.gate = new Promise((r) => (release = r));
    const s = new Store(memoryPersistence({}), remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    await s.sync(); // let the startup pull settle
    s.commit([add('a')]);
    const p = s.sync();
    await new Promise((r) => setTimeout(r, 0)); // the push has gone out and is waiting
    s.commit([add('b')]); // arrives mid-flight
    remote.gate = null;
    release();
    await p;
    expect(remote.pushes).toHaveLength(2);
    expect(remote.server.members.map((m) => m.id).sort()).toEqual(['a', 'b']);
    expect(s.getState().tables.members).toHaveLength(2);
    expect(s.getState().queue).toHaveLength(0);
  });

  it('does not queue in local mode', async () => {
    const remote = fakeRemote();
    const s = new Store(memoryPersistence({ mode: 'local' }), remote);
    await s.init();
    s.commit([add('a')]);
    expect(s.getState().queue).toHaveLength(0);
    await s.sync();
    expect(remote.pushes).toHaveLength(0);
  });

  it('keeps remote changes made by other devices', async () => {
    const remote = fakeRemote();
    const s = new Store(memoryPersistence({}), remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    await remote.push(null, [add('other-device')]);
    s.commit([add('me')]);
    await s.sync();
    expect(s.getState().tables.members.map((m) => m.id).sort()).toEqual(['me', 'other-device']);
  });

  it('pulls only changes after the first full load, and applies deletes', async () => {
    const remote = fakeRemote();
    const s = new Store(memoryPersistence({}), remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    await remote.push(null, [add('a'), add('b')]);
    await s.sync();
    expect(remote.sinces[0]).toBeUndefined(); // the startup pass is a full load
    expect(s.getState().tables.members).toHaveLength(2);

    await remote.push(null, [{ t: 'delete', table: 'members', id: 'a' }, { t: 'upsert', table: 'members', row: { id: 'b', name: 'Bee' } }]);
    await s.sync();
    expect(typeof remote.sinces.at(-1)).toBe('number');
    expect(s.getState().tables.members).toEqual([{ id: 'b', name: 'Bee', color: '#000' }]);
  });

  it('keeps unsent ops out of the saved base', async () => {
    const remote = fakeRemote();
    remote.fail = new ApiError('offline', 'network');
    const p = memoryPersistence({});
    const s = new Store(p, remote, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    s.commit([add('a')]);
    await Promise.resolve();
    expect(p.saved?.base.members).toHaveLength(0);
    expect(p.saved?.queue).toHaveLength(1);
    // Reloading the app rebuilds tables from base + queue.
    const s2 = new Store(memoryPersistence({}, { base: p.saved!.base, queue: p.saved!.queue, since: 5 }), remote, { retryMs: 60_000 });
    await s2.init();
    expect(s2.getState().tables.members.map((m) => m.id)).toEqual(['a']);
  });

  it('does a full load after upgrading from the old save format', async () => {
    const remote = fakeRemote();
    await remote.push(null, [add('server')]);
    const old = { ...emptyTables(), members: [{ id: 'stale', name: 'x', color: '#000' }] };
    const s = new Store(memoryPersistence({}, { tables: old, queue: [] }), remote, { retryMs: 60_000 });
    await s.init();
    await s.sync();
    expect(remote.sinces[0]).toBeUndefined();
    expect(s.getState().tables.members.map((m) => m.id)).toEqual(['server']);
  });

  it('works with an older Code.gs that always returns everything', async () => {
    const remote = fakeRemote();
    const legacy: Remote = {
      pull: async (c) => ({ tables: (await remote.pull(c)).tables }),
      push: async (c, ops) => ({ tables: (await remote.push(c, ops)).tables }),
    };
    const s = new Store(memoryPersistence({}), legacy, { flushDelayMs: 60_000, retryMs: 60_000 });
    await s.init();
    s.commit([add('a')]);
    await s.sync();
    await remote.push(null, [{ t: 'delete', table: 'members', id: 'a' }]);
    await s.sync();
    expect(s.getState().tables.members).toHaveLength(0);
  });
});
