// IndexedDB persistence for tables + queue; config lives in localStorage.
import { openDB, type IDBPDatabase } from 'idb';
import type { Config, Persistence } from './store';
import type { Op, Tables } from './types';

const DB_NAME = 'rumah';
const STORE = 'kv';
const CONFIG_KEY = 'rumah.config';

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore(STORE);
    },
  });
  return dbp;
}

export const idbPersistence: Persistence = {
  async load() {
    const d = await db();
    const [tables, queue] = await Promise.all([
      d.get(STORE, 'tables') as Promise<Tables | undefined>,
      d.get(STORE, 'queue') as Promise<Op[] | undefined>,
    ]);
    return { tables, queue };
  },
  async save(tables, queue) {
    const d = await db();
    const tx = d.transaction(STORE, 'readwrite');
    await Promise.all([tx.store.put(tables, 'tables'), tx.store.put(queue, 'queue'), tx.done]);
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
