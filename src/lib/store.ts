// App state: the data tables, the queue of unsent changes and the sync status.
//
// Every change goes through `commit(ops)`: it is applied locally right away
// (so the UI feels instant and works offline), saved to IndexedDB, and
// queued. In Sheets mode the queue is flushed to Apps Script in batches; the
// response carries the full latest data, which becomes the new base with any
// still-unsent ops re-applied on top.
import { applyOps, normalizeTables } from './ops';
import { emptyTables, type Op, type TableName, type Tables } from './types';
import { ApiError, type RemoteConfig } from './api';

export type Mode = 'none' | 'local' | 'sheets';

export interface Config {
  mode: Mode;
  url: string;
  passcode: string;
  memberId?: string;
  bufferDays: number;
  /** Gemini is configured in Apps Script (reported by ping). */
  hasGemini?: boolean;
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export interface State {
  ready: boolean;
  config: Config;
  tables: Tables;
  queue: Op[];
  sync: { status: SyncStatus; lastSync?: string; error?: string };
}

export interface Persistence {
  load(): Promise<{ tables?: Tables; queue?: Op[] }>;
  save(tables: Tables, queue: Op[]): Promise<void>;
  clear(): Promise<void>;
  loadConfig(): Config | null;
  saveConfig(c: Config): void;
}

type RawTables = Partial<Record<TableName, Record<string, unknown>[]>>;

export interface Remote {
  pull(cfg: RemoteConfig): Promise<{ tables: RawTables }>;
  push(cfg: RemoteConfig, ops: Op[]): Promise<{ tables: RawTables }>;
}

export const DEFAULT_CONFIG: Config = { mode: 'none', url: '', passcode: '', bufferDays: 2 };

/** Max ops per request, to stay well inside Apps Script limits. */
const BATCH = 400;

export class Store {
  private state: State;
  private listeners = new Set<() => void>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private inflight: Promise<void> | null = null;
  private again = false;

  constructor(
    private persist: Persistence,
    private remote: Remote,
    private opts: { flushDelayMs?: number; retryMs?: number } = {},
  ) {
    this.state = {
      ready: false,
      config: { ...DEFAULT_CONFIG, ...(persist.loadConfig() ?? {}) },
      tables: emptyTables(),
      queue: [],
      sync: { status: 'idle' },
    };
  }

  getState = (): State => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  private get remoteCfg(): RemoteConfig | null {
    const c = this.state.config;
    return c.mode === 'sheets' && c.url ? { url: c.url, passcode: c.passcode } : null;
  }

  async init(): Promise<void> {
    const saved = await this.persist.load();
    this.set({
      ready: true,
      tables: { ...emptyTables(), ...(saved.tables ?? {}) },
      queue: saved.queue ?? [],
    });
    if (this.remoteCfg) void this.sync();
  }

  commit(ops: Op[]): void {
    if (ops.length === 0) return;
    const tables = applyOps(this.state.tables, ops);
    const queue = this.state.config.mode === 'sheets' ? [...this.state.queue, ...ops] : this.state.queue;
    this.set({ tables, queue });
    void this.persist.save(tables, queue);
    this.scheduleFlush();
  }

  private scheduleFlush() {
    if (!this.remoteCfg) return;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.sync();
    }, this.opts.flushDelayMs ?? 800);
  }

  /** Push queued ops (if any) and pull the latest data. */
  sync(): Promise<void> {
    if (this.inflight) {
      // Requested while a sync is running: run another pass afterwards so
      // ops committed in the meantime aren't left waiting.
      this.again = true;
      return this.inflight;
    }
    this.inflight = (async () => {
      let ok: boolean;
      do {
        this.again = false;
        ok = await this.doSync();
      } while (ok && this.again);
    })().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** One push/pull pass. Returns false if it failed. */
  private async doSync(): Promise<boolean> {
    const cfg = this.remoteCfg;
    if (!cfg) return false;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.set({ sync: { ...this.state.sync, status: 'syncing', error: undefined } });
    try {
      let raw: RawTables;
      let rounds = 0;
      // Push in batches until the queue is drained. Ops committed while a
      // request is in flight stay queued and go out in the next round.
      do {
        const batch = this.state.queue.slice(0, BATCH);
        const res = batch.length ? await this.remote.push(cfg, batch) : await this.remote.pull(cfg);
        raw = res.tables;
        this.state = { ...this.state, queue: this.state.queue.slice(batch.length) };
      } while (this.state.queue.length > 0 && ++rounds < 20);

      if (this.state.queue.length > 0) this.scheduleFlush();
      const base = normalizeTables(raw);
      const tables = applyOps(base, this.state.queue);
      this.set({ tables, sync: { status: 'idle', lastSync: new Date().toISOString() } });
      await this.persist.save(tables, this.state.queue);
      return true;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String((e as Error)?.message ?? e), 'server');
      this.set({
        queue: this.state.queue,
        sync: { ...this.state.sync, status: err.kind === 'network' ? 'offline' : 'error', error: err.message },
      });
      if (err.kind !== 'auth') {
        this.retryTimer = setTimeout(() => void this.sync(), this.opts.retryMs ?? 20_000);
      }
      return false;
    }
  }

  setConfig(patch: Partial<Config>): void {
    const config = { ...this.state.config, ...patch };
    this.persist.saveConfig(config);
    this.set({ config });
  }

  /** Replace all data (local mode / initial load) without queueing. */
  replaceTables(tables: Tables): void {
    this.set({ tables });
    void this.persist.save(tables, this.state.queue);
  }

  /** Forget everything stored on this device. */
  async reset(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    await this.persist.clear();
    this.persist.saveConfig(DEFAULT_CONFIG);
    this.set({ config: { ...DEFAULT_CONFIG }, tables: emptyTables(), queue: [], sync: { status: 'idle' } });
  }
}
