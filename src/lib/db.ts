// IndexedDB persistence for tables + queue; config lives in localStorage.
import { openDB, type IDBPDatabase } from 'idb';
import type { Config, Lock, Persistence, Saved } from './store';
import type { Op, Tables } from './types';

const DB_NAME = 'rumah';
const STORE = 'kv';
const CONFIG_KEY = 'rumah.config';

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  if (!dbp) {
    const opening = openDB(DB_NAME, 1, {
      upgrade(d) {
        d.createObjectStore(STORE);
      },
    });
    dbp = opening;
    // Don't keep a failed open around: the next save tries again.
    opening.catch(() => {
      if (dbp === opening) dbp = null;
    });
  }
  return dbp;
}

/** One value of its own next to the tables (e.g. photos waiting to be sent). Cleared with them. */
export const kvGet = async <T>(key: string): Promise<T | undefined> => (await db()).get(STORE, key) as Promise<T | undefined>;
export const kvSet = async (key: string, value: unknown): Promise<void> => void (await (await db()).put(STORE, value, key));

/** How long to wait for another tab's sync. A tab the phone has frozen could hold the lock for good. */
const LOCK_WAIT_MS = 30_000;

/** One tab syncs at a time (Web Locks). Without support, or after waiting too long, it just runs. */
export const syncLock: Lock = async (job) => {
  if (typeof navigator === 'undefined' || !navigator.locks) return job();
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), LOCK_WAIT_MS);
  let started = false;
  try {
    return await navigator.locks.request('rumah-sync', { signal: stop.signal }, () => {
      started = true;
      clearTimeout(timer);
      return job();
    });
  } catch (e) {
    if (started) throw e;
    return job();
  } finally {
    clearTimeout(timer);
  }
};

export const idbPersistence: Persistence = {
  async load() {
    const d = await db();
    const [base, queue, meta, tables] = await Promise.all([
      d.get(STORE, 'base') as Promise<Tables | undefined>,
      d.get(STORE, 'queue') as Promise<Op[] | undefined>,
      d.get(STORE, 'meta') as Promise<Pick<Saved, 'since' | 'lastFull'> | undefined>,
      d.get(STORE, 'tables') as Promise<Tables | undefined>,
    ]);
    return base ? { base, queue, ...meta } : { tables, queue };
  },
  async save({ base, queue, since, lastFull }, merge) {
    const d = await db();
    const tx = d.transaction(STORE, 'readwrite');
    const next = merge ? merge(((await tx.store.get('queue')) as Op[] | undefined) ?? []) : queue;
    await Promise.all([
      tx.store.put(base, 'base'),
      tx.store.put(next, 'queue'),
      tx.store.put({ since, lastFull }, 'meta'),
      tx.store.delete('tables'),
      tx.done,
    ]);
    return next;
  },
  /** Only the unsent changes: the confirmed data on disk is still right, so don't rewrite it. */
  async saveQueue(queue, merge) {
    const d = await db();
    // Read and write in one transaction: another tab's save cannot slip in between.
    const tx = d.transaction(STORE, 'readwrite');
    const next = merge ? merge(((await tx.store.get('queue')) as Op[] | undefined) ?? []) : queue;
    await Promise.all([tx.store.put(next, 'queue'), tx.done]);
    return next;
  },
  async clear() {
    const d = await db();
    await d.clear(STORE);
  },
  loadConfig() {
    try {
      const raw = localStorage.getItem(CONFIG_KEY);
      return raw ? (JSON.parse(raw) as Config) : null;
    } catch {
      return null;
    }
  },
  saveConfig(c) {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
  },
};
