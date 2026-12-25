import { useMemo, useSyncExternalStore } from 'react';
import { api, type RemoteConfig } from '@/lib/api';
import { idbPersistence, syncLock } from '@/lib/db';
import { forecast, type Forecast } from '@/lib/predict';
import { purchaseTimes } from '@/lib/shoppingTrip';
import { Store, type State } from '@/lib/store';
import { isoDate } from '@/lib/dates';
import type { Item, ItemEvent, Op } from '@/lib/types';

export const appStore = new Store(idbPersistence, api, { lock: syncLock });

export function useApp() {
  return useSyncExternalStore(appStore.subscribe, appStore.getState);
}

/**
 * Subscribe to one part of the state. The component redraws only when that part changes, not on
 * every sync tick or unrelated edit. The selector must return something stored in the state
 * (a table, a config value), not a new object.
 */
export function useAppSelector<T>(select: (s: State) => T): T {
  return useSyncExternalStore(appStore.subscribe, () => select(appStore.getState()));
}

const pickMe = (s: State) => s.tables.members.find((m) => m.id === s.config.memberId) ?? s.tables.members[0];

export function commit(ops: Op[]) {
  appStore.commit(ops);
}

export function useMe() {
  return useAppSelector(pickMe);
}

/** The current member id (outside React). */
export function currentMemberId(): string | undefined {
  const { config, tables } = appStore.getState();
  return tables.members.find((m) => m.id === config.memberId)?.id ?? tables.members[0]?.id;
}

/** Connection to the Sheet, or null in local (offline demo) mode. AI calls need this. */
export function remoteConfig(): RemoteConfig | null {
  const c = appStore.getState().config;
  return c.mode === 'sheets' && c.url ? { url: c.url, passcode: c.passcode } : null;
}

export interface ItemWithForecast {
  item: Item;
  f: Forecast;
}

// One shared result for every screen that asks (page, tab badge, reminders): the forecast used to
// be worked out again by each of them on every change.
let forecastCache: { items: Item[]; events: ItemEvent[]; buffer: number; day: string; out: ItemWithForecast[] } | null = null;
/** Last result per item, so an item whose forecast did not change keeps the same objects (rows skip redrawing). */
let forecastById = new Map<string, { entry: ItemWithForecast; sig: string }>();

/** All active items with their forecast. Cached until the items, their history, the buffer or the day changes. */
export function forecastsFor(items: Item[], events: ItemEvent[], bufferDays: number): ItemWithForecast[] {
  const day = isoDate();
  const c = forecastCache;
  if (c && c.items === items && c.events === events && c.buffer === bufferDays && c.day === day) return c.out;
  const byItem = new Map<string, ItemEvent[]>();
  for (const e of events) {
    const list = byItem.get(e.itemId);
    if (list) list.push(e);
    else byItem.set(e.itemId, [e]);
  }
  const now = new Date();
  const purchases = purchaseTimes(events);
  const next = new Map<string, { entry: ItemWithForecast; sig: string }>();
  const out: ItemWithForecast[] = [];
  for (const item of items) {
    if (item.archived) continue;
    const f = forecast(item, byItem.get(item.id) ?? [], { now, defaultBufferDays: bufferDays, purchases });
    const sig = JSON.stringify(f);
    const prev = forecastById.get(item.id);
    const entry = prev && prev.sig === sig ? (prev.entry.item === item ? prev.entry : { item, f: prev.entry.f }) : { item, f };
    next.set(item.id, { entry, sig });
    out.push(entry);
  }
  forecastById = next;
  forecastCache = { items, events, buffer: bufferDays, day, out };
  return out;
}

export function useForecasts(): ItemWithForecast[] {
  const items = useAppSelector((s) => s.tables.items);
  const events = useAppSelector((s) => s.tables.events);
  const bufferDays = useAppSelector((s) => s.config.bufferDays);
  return forecastsFor(items, events, bufferDays);
}

export function useLocationsMap() {
  const { tables } = useApp();
  return useMemo(() => new Map(tables.locations.map((l) => [l.id, l.name])), [tables.locations]);
}

export function useMembersMap() {
  const { tables } = useApp();
  return useMemo(() => new Map(tables.members.map((m) => [m.id, m])), [tables.members]);
}
