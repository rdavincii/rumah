import { describe, expect, it } from 'vitest';
import { Store, type Config, type Persistence, type Remote } from '@/lib/store';
import { ApiError } from '@/lib/api';
import { applyOps } from '@/lib/ops';
import { emptyTables, type Op, type Tables } from '@/lib/types';

function memoryPersistence(config: Partial<Config>): Persistence & { saved?: { tables: Tables; queue: Op[] } } {
  const p: Persistence & { saved?: { tables: Tables; queue: Op[] } } = {
    async load() {
      return {};
    },
    async save(tables, queue) {
      p.saved = { tables, queue };
    },
    async clear() {},
    loadConfig: () => ({ mode: 'sheets', url: 'https://x', passcode: 'p', bufferDays: 2, ...config }),
    saveConfig() {},
  };
  return p;
}

/** Fake Apps Script: keeps its own tables, applies pushed ops, can be told to fail. */
function fakeRemote() {
  let server = emptyTables();
  const r = {
    fail: null as ApiError | null,
    pushes: [] as Op[][],
    gate: null as Promise<void> | null,
    async pull() {
      if (r.fail) throw r.fail;
      return { tables: structuredClone(server) as never };
    },
    async push(_cfg: unknown, ops: Op[]) {
      if (r.gate) await r.gate;
      if (r.fail) throw r.fail;
      r.pushes.push(ops);
      server = applyOps(server, ops);
      return { tables: structuredClone(server) as never };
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
});
