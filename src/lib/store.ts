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
import { applyOps, mergeTables, newId, normalizeTables, shareTables, type DeletedRef } from './ops';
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
  /** Set while this device cannot write its data down (storage full or blocked). */
  storageError?: string;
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

export type MergeQueue = (disk: Op[]) => Op[];

/** Runs `job` while no other tab is syncing. */
export type Lock = (job: () => Promise<boolean>) => Promise<boolean>;

export interface Persistence {
  load(): Promise<Saved>;
  /**
   * `merge` turns the queue on disk into the one to write, in the same step, so two open tabs never
   * overwrite each other's unsent changes. Resolves with the queue that was written.
   */
  save(data: Required<Pick<Saved, 'base' | 'queue'>> & Pick<Saved, 'since' | 'lastFull'>, merge?: MergeQueue): Promise<Op[] | void>;
  /** Optional fast path: write only the unsent changes (the confirmed data on disk is unchanged). */
  saveQueue?(queue: Op[], merge?: MergeQueue): Promise<Op[] | void>;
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
/** Shown when the device refuses to store data. */
const STORAGE_ERROR = 'This phone could not save your changes (storage is full or blocked). Keep Rumah open until it has synced.';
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
  /** True while the confirmed data on disk is the same as `base`, so only the queue needs writing. */
  private baseSaved = false;
  /** Ids of changes this tab knows the Sheet has. */
  private sent = new Set<string>();
  /** Ids of changes this tab has seen on disk. One that is gone from there was sent by another tab. */
  private onDisk = new Set<string>();
  /** Failed syncs in a row, to wait longer between retries. */
  private fails = 0;

  constructor(
    private persist: Persistence,
    private remote: Remote,
    private opts: { flushDelayMs?: number; retryMs?: number; lock?: Lock } = {},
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

  /**
   * Write to the device. Never throws: a failure is reported in `storageError` so the app can say so.
   * In Sheets mode a change only grows the queue, so only the queue is written; everything is
   * written again after a sync has changed the confirmed data.
   */
  private async save(): Promise<void> {
    try {
      const base = this.base;
      const queue = this.state.queue;
      if (this.state.config.mode === 'sheets' && this.baseSaved && this.persist.saveQueue) {
        this.wrote(await this.persist.saveQueue(queue, this.mergeQueue(queue)));
      } else {
        const merge = this.state.config.mode === 'sheets' ? this.mergeQueue(queue) : undefined;
        this.wrote(await this.persist.save({ base, queue, since: this.since, lastFull: this.lastFull }, merge));
        if (this.base === base) this.baseSaved = true;
      }
      if (this.state.storageError) this.set({ storageError: undefined });
    } catch {
      this.baseSaved = false;
      if (!this.state.storageError) this.set({ storageError: STORAGE_ERROR });
    }
  }

  /** Another tab's unsent changes stay on disk; what either tab has sent already goes. */
  private mergeQueue(mine: Op[]): MergeQueue {
    return (disk) => {
      const there = new Set(disk.map((o) => o.oid));
      const own = new Set(mine.map((o) => o.oid));
      const keep = mine.filter((o) => !o.oid || !(this.sent.has(o.oid) || (this.onDisk.has(o.oid) && !there.has(o.oid))));
      const others = disk.filter((o) => o.oid && !own.has(o.oid) && !this.sent.has(o.oid));
      return [...others, ...keep];
    };
  }

  private wrote(queue: Op[] | void) {
    for (const o of queue ?? []) if (o.oid) this.onDisk.add(o.oid);
  }

  /**
   * Before sending (one tab at a time): drop what another tab has sent meanwhile, and take over what
   * another tab left unsent, e.g. because it was closed. The Sheet skips a change that arrives twice.
   */
  private async shareQueue(): Promise<void> {
    if (!this.persist.saveQueue) return;
    let written: Op[] | void;
    const mine = this.state.queue;
    try {
      written = await this.persist.saveQueue(mine, this.mergeQueue(mine));
    } catch {
      return; // storage trouble is reported by save()
    }
    this.wrote(written);
    if (!written) return;
    const before = new Set(mine);
    // Changes made while we were reading are not in `written` yet.
    const queue = [...written, ...this.state.queue.filter((o) => !before.has(o))];
    if (queue.length === this.state.queue.length && queue.every((o, i) => o.oid === this.state.queue[i]!.oid)) return;
    const known = new Set(this.state.queue.map((o) => o.oid));
    const taken = queue.filter((o) => !known.has(o.oid));
    this.set({ queue, tables: taken.length ? applyOps(this.state.tables, taken) : this.state.tables });
  }

  private setBase(base: Tables) {
    this.base = base;
    this.baseSaved = false;
  }

  private get remoteCfg(): RemoteConfig | null {
    const c = this.state.config;
    return c.mode === 'sheets' && c.url ? { url: c.url, passcode: c.passcode } : null;
  }

  async init(): Promise<void> {
    let saved: Saved = {};
    let storageError: string | undefined;
    try {
      saved = await this.persist.load();
    } catch {
      // Storage is blocked (private browsing, no space): run from memory rather than hang on the splash screen.
      storageError = STORAGE_ERROR;
    }
    const queue = saved.queue ?? [];
    this.wrote(queue);
    if (saved.base) {
      this.base = { ...emptyTables(), ...saved.base };
      this.since = saved.since;
      this.lastFull = saved.lastFull;
      this.baseSaved = true;
    } else if (saved.tables) {
      // Older save: tables already include the queue. Use it until the first (full) pull.
      this.setBase({ ...emptyTables(), ...saved.tables });
      this.since = undefined;
    }
    const tables = saved.base ? applyOps(this.base, queue) : this.base;
    this.set({ ready: true, tables, queue, storageError });
    if (this.remoteCfg) void this.sync();
  }

  commit(ops: Op[]): void {
    if (ops.length === 0) return;
    const tables = applyOps(this.state.tables, ops);
    const sheets = this.state.config.mode === 'sheets';
    // Each queued change gets its own id, so the Sheet can ignore one that arrives twice.
    // (Always a new id: an Undo is built from the original op and must not look like a repeat.)
    const queue = sheets ? [...this.state.queue, ...ops.map((op) => ({ ...op, oid: newId() }))] : this.state.queue;
    if (!sheets) this.setBase(tables);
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
        ok = await (this.opts.lock ? this.opts.lock(() => this.doSync()) : this.doSync());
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
    let progressed = false;
    await this.shareQueue();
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
        const gone = new Set(batch);
        for (const o of batch) if (o.oid) this.sent.add(o.oid);
        this.state = { ...this.state, queue: this.state.queue.filter((o) => !gone.has(o)) };
        progressed = true;
        // Write each confirmed batch down at once: if the next one fails, or the app is closed,
        // this one is not sent a second time.
        if (this.state.queue.length > 0) await this.save();
      } while (this.state.queue.length > 0 && ++rounds < 20);

      if (this.state.queue.length > 0) this.scheduleFlush();
      this.fails = 0;
      // Rows that came back unchanged keep their identity, so screens don't redraw for nothing.
      const tables = shareTables(this.state.tables, applyOps(this.base, this.state.queue));
      this.set({ tables, sync: { status: 'idle', lastSync: new Date().toISOString() } });
      await this.save();
      return true;
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String((e as Error)?.message ?? e), 'server');
      this.set({
        queue: this.state.queue,
        // Some batches may have gone through before the failure: show what the Sheet confirmed.
        tables: progressed ? shareTables(this.state.tables, applyOps(this.base, this.state.queue)) : this.state.tables,
        sync: { ...this.state.sync, status: err.kind === 'network' ? 'offline' : 'error', error: err.message },
      });
      if (progressed) await this.save();
      if (err.kind !== 'auth') {
        // Wait longer after each failure in a row (20 s, 40 s ... up to 5 min) instead of hammering the Sheet.
        const wait = Math.min((this.opts.retryMs ?? 20_000) * 2 ** Math.min(this.fails, 4), 300_000);
        this.fails++;
        this.retryTimer = setTimeout(() => void this.sync(), wait);
      }
      return false;
    }
  }

  /** Fold a server response into `base`. */
  private absorb(res: PullResult) {
    const full = res.full !== false && (res.full === true || res.now === undefined);
    if (full) {
      this.setBase(normalizeTables(res.tables));
      this.lastFull = Date.now();
    } else {
      this.setBase(mergeTables(this.base, res.tables, res.deleted));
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
    this.setBase(tables);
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
    this.setBase(emptyTables());
    this.since = undefined;
    this.lastFull = undefined;
    this.fails = 0;
    this.sent.clear();
    this.onDisk.clear();
    this.set({ config: { ...DEFAULT_CONFIG }, tables: emptyTables(), queue: [], sync: { status: 'idle' } });
  }
}
