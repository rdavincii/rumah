import { useMemo, useSyncExternalStore } from 'react';
import { api, type RemoteConfig } from '@/lib/api';
import { idbPersistence } from '@/lib/db';
import { forecast, type Forecast } from '@/lib/predict';
import { purchaseTimes } from '@/lib/shoppingTrip';
import { Store } from '@/lib/store';
import type { Item, Op } from '@/lib/types';

export const appStore = new Store(idbPersistence, api);

export function useApp() {
  return useSyncExternalStore(appStore.subscribe, appStore.getState);
}

export function commit(ops: Op[]) {
  appStore.commit(ops);
}

export function useMe() {
  const { config, tables } = useApp();
  return tables.members.find((m) => m.id === config.memberId) ?? tables.members[0];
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

/** All active items with their forecast, recomputed only when data changes. */
export function useForecasts(): ItemWithForecast[] {
  const { tables, config } = useApp();
  const { items, events } = tables;
  return useMemo(() => {
    const byItem = new Map<string, typeof events>();
    for (const e of events) {
      const list = byItem.get(e.itemId);
      if (list) list.push(e);
      else byItem.set(e.itemId, [e]);
    }
    const now = new Date();
    const purchases = purchaseTimes(events);
    return items
      .filter((i) => !i.archived)
      .map((item) => ({ item, f: forecast(item, byItem.get(item.id) ?? [], { now, defaultBufferDays: config.bufferDays, purchases }) }));
  }, [items, events, config.bufferDays]);
}

export function useLocationsMap() {
  const { tables } = useApp();
  return useMemo(() => new Map(tables.locations.map((l) => [l.id, l.name])), [tables.locations]);
}

export function useMembersMap() {
  const { tables } = useApp();
  return useMemo(() => new Map(tables.members.map((m) => [m.id, m])), [tables.members]);
}
