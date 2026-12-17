// App state: the data tables, the queue of unsent changes and the sync status.
//
// Every change goes through `commit(ops)`: it is applied locally right away
// (so the UI feels instant and works offline), saved to IndexedDB, and
// queued. In Sheets mode the queue is flushed to Apps Script in batches.
//
// Sync is incremental: the store keeps `base` (the data as last confirmed by
// the Sheet) and a `since` stamp. Each request asks only for rows changed after
// `since` (plus deleted ids), merges them into `base`, and re-applies the
// still-unsent ops on top to get `tables`. A full reload happens on first
// connect and every 12 hours, which also picks up manual edits in the Sheet
// that missed their change stamp.
import { applyOps, mergeTables, normalizeTables, type DeletedRef } from './ops';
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

/** What is kept on the device between launches. */
export interface Saved {
  /** Data as last confirmed by the Sheet (or all data in local mode). */
  base?: Tables;
  queue?: Op[];
  /** Server time (ms) of the last pull; next pull asks for changes after it. */
  since?: number;
  /** Device time (ms) of the last full reload. */
  lastFull?: number;
  /** Pre-incremental versions saved `tables` (base + queue) only. */
  tables?: Tables;
}

export interface Persistence {
  load(): Promise<Saved>;
  save(data: Required<Pick<Saved, 'base' | 'queue'>> & Pick<Saved, 'since' | 'lastFull'>): Promise<void>;
  clear(): Promise<void>;
  loadConfig(): Config | null;
  saveConfig(c: Config): void;
}

type RawTables = Partial<Record<TableName, Record<string, unknown>[]>>;

export interface PullResult {
  tables: RawTables;
  deleted?: DeletedRef[];
  /** Server time of this response (missing on an older Code.gs = full data). */
  now?: number;
  /** True when `tables` holds every row, not just changes. */
  full?: boolean;
}

export interface Remote {
  pull(cfg: RemoteConfig, since?: number): Promise<PullResult>;
  push(cfg: RemoteConfig, ops: Op[], since?: number): Promise<PullResult>;
}

export const DEFAULT_CONFIG: Config = { mode: 'none', url: '', passcode: '', bufferDays: 2 };

/** Max ops per request, to stay well inside Apps Script limits. */
const BATCH = 400;
/** Reload everything this often, to catch edits made directly in the Sheet. */
const FULL_EVERY_MS = 12 * 3600_000;
/** Ask for a little overlap, so a write that landed while we were reading is never missed. */
const OVERLAP_MS = 60_000;

export class Store {
  private state: State;
  private base: Tables = emptyTables();
  private since: number | undefined;
  private lastFull: number | undefined;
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

  private save() {
    return this.persist.save({ base: this.base, queue: this.state.queue, since: this.since, lastFull: this.lastFull });
  }

  private get remoteCfg(): RemoteConfig | null {
    const c = this.state.config;
    return c.mode === 'sheets' && c.url ? { url: c.url, passcode: c.passcode } : null;
  }

  async init(): Promise<void> {
    const saved = await this.persist.load();
    const queue = saved.queue ?? [];
    if (saved.base) {
      this.base = { ...emptyTables(), ...saved.base };
      this.since = saved.since;
      this.lastFull = saved.lastFull;
    } else if (saved.tables) {
      // Older save: tables already include the queue. Use it until the first (full) pull.
      this.base = { ...emptyTables(), ...saved.tables };
      this.since = undefined;
    }
    const tables = saved.base ? applyOps(this.base, queue) : this.base;
    this.set({ ready: true, tables, queue });
    if (this.remoteCfg) void this.sync();
  }

  commit(ops: Op[]): void {
    if (ops.length === 0) return;
    const tables = applyOps(this.state.tables, ops);
    const sheets = this.state.config.mode === 'sheets';
    const queue = sheets ? [...this.state.queue, ...ops] : this.state.queue;
    if (!sheets) this.base = tables;
    this.set({ tables, queue });
    void this.save();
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
  sync(opts: { full?: boolean } = {}): Promise<void> {
    if (opts.full) this.since = undefined;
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
      let rounds = 0;
      const wantFull = this.since === undefined || !this.lastFull || Date.now() - this.lastFull > FULL_EVERY_MS;
      let since = wantFull ? undefined : Math.max(0, this.since! - OVERLAP_MS);
      // Push in batches until the queue is drained. Ops committed while a
      // request is in flight stay queued and go out in the next round.
      do {
        const batch = this.state.queue.slice(0, BATCH);
        const res = batch.length ? await this.remote.push(cfg, batch, since) : await this.remote.pull(cfg, since);
        this.absorb(res);
        // Later rounds only need what changed since this response.
        if (res.now) since = Math.max(0, res.now - OVERLAP_MS);
        this.state = { ...this.state, queue: this.state.queue.slice(batch.length) };
      } while (this.state.queue.length > 0 && ++rounds < 20);

      if (this.state.queue.length > 0) this.scheduleFlush();
      const tables = applyOps(this.base, this.state.queue);
      this.set({ tables, sync: { status: 'idle', lastSync: new Date().toISOString() } });
      await this.save();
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

  /** Fold a server response into `base`. */
  private absorb(res: PullResult) {
    const full = res.full !== false && (res.full === true || res.now === undefined);
    if (full) {
      this.base = normalizeTables(res.tables);
      this.lastFull = Date.now();
    } else {
      this.base = mergeTables(this.base, res.tables, res.deleted);
    }
    this.since = res.now;
  }

  setConfig(patch: Partial<Config>): void {
    const config = { ...this.state.config, ...patch };
    this.persist.saveConfig(config);
    this.set({ config });
  }

  /** Replace all data (local mode / initial load) without queueing. */
  replaceTables(tables: Tables): void {
    this.base = tables;
    this.since = undefined;
    this.set({ tables: applyOps(tables, this.state.queue) });
    void this.save();
  }

  /** Forget everything stored on this device. */
  async reset(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    await this.persist.clear();
    this.persist.saveConfig(DEFAULT_CONFIG);
    this.base = emptyTables();
    this.since = undefined;
    this.lastFull = undefined;
    this.set({ config: { ...DEFAULT_CONFIG }, tables: emptyTables(), queue: [], sync: { status: 'idle' } });
  }
}
