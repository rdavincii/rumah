// IndexedDB persistence for tables + queue; config lives in localStorage.
import { openDB, type IDBPDatabase } from 'idb';
import type { Config, Persistence, Saved } from './store';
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
  async save({ base, queue, since, lastFull }) {
    const d = await db();
    const tx = d.transaction(STORE, 'readwrite');
    await Promise.all([
      tx.store.put(base, 'base'),
      tx.store.put(queue, 'queue'),
      tx.store.put({ since, lastFull }, 'meta'),
      tx.store.delete('tables'),
      tx.done,
    ]);
  },
  /** Only the unsent changes: the confirmed data on disk is still right, so don't rewrite it. */
  async saveQueue(queue) {
    const d = await db();
    await d.put(STORE, queue, 'queue');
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
