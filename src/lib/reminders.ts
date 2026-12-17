import { setAppBadge, currentSubscription, deviceLabel } from './push';
// Daily push reminders. The phone can't wake itself up, so the Google Sheet
// does it: each device uploads a small snapshot of the forecast (what to buy
// by when, what's expiring), and an Apps Script timer sends a Web Push
// notification straight to Rumah once a day, even if nobody opens it.
import { useEffect } from 'react';
import { appStore, useApp, useForecasts, type ItemWithForecast } from '@/app/state';
import { api } from './api';
import { isoDate } from './dates';

export interface ReminderRow {
  id: string;
  name: string;
  /** Member id, or '' for shared. */
  owner: string;
  /** YYYY-MM-DD dates in local time ('' if unknown). */
  buyBy: string;
  runOut: string;
  expiry: string;
  openExpiry: string;
  restock: boolean;
  status: string;
  onList: boolean;
}

export function reminderRows(list: ItemWithForecast[], onList: Set<string>): ReminderRow[] {
  const d = (x?: Date | string | null) => (x ? isoDate(x) : '');
  return list
    .filter(({ item }) => !item.archived)
    .map(({ item, f }) => ({
      id: item.id,
      name: item.name,
      owner: item.ownerId ?? '',
      buyBy: d(f.buyBy),
      runOut: d(f.runOutDate),
      expiry: item.qty > 0 ? item.expiryDate ?? '' : '',
      openExpiry: item.qty > 0 ? d(f.openExpiry) : '',
      restock: f.needsRestock,
      status: f.status,
      onList: onList.has(item.id),
    }))
    // Only rows that can ever trigger a reminder; keeps the upload small.
    .filter((r) => r.buyBy || r.expiry || r.openExpiry || r.restock);
}

const HASH_KEY = 'rumah.forecastHash';

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

/** Keep the Sheet's copy of the forecast fresh (Sheets mode only). Mounted once in Layout. */
export function useForecastUpload() {
  const forecasts = useForecasts();
  const { config, tables } = useApp();
  // Home Screen icon badge: how many things need buying (works without a Sheet).
  const toBuy = forecasts.filter(({ f }) => f.needsRestock).length;
  useEffect(() => setAppBadge(toBuy), [toBuy]);
  useEffect(() => {
    if (config.mode !== 'sheets' || !config.url) return;
    const onList = new Set(tables.shopping.filter((s) => s.itemId && !s.checked).map((s) => s.itemId!));
    const rows = reminderRows(forecasts, onList);
    const key = hash(JSON.stringify(rows) + isoDate());
    if (localStorage.getItem(HASH_KEY) === key) return;
    const t = setTimeout(() => {
      const cfg = appStore.getState().config;
      api
        .saveForecast({ url: cfg.url, passcode: cfg.passcode }, rows)
        .then(() => localStorage.setItem(HASH_KEY, key))
        .catch(() => {
          /* offline or old Code.gs: try again on the next change */
        });
    }, 5000);
    return () => clearTimeout(t);
  }, [forecasts, tables.shopping, config.mode, config.url]);

  // Personal reminders go to the devices registered to a member, so re-register this device
  // when someone else starts using it (the avatar switcher).
  const memberId = config.memberId;
  useEffect(() => {
    if (config.mode !== 'sheets' || !config.url || !memberId) return;
    const KEY = 'rumah.pushMember';
    if (localStorage.getItem(KEY) === memberId) return;
    let cancelled = false;
    void currentSubscription()
      .then((sub) => {
        if (!sub || cancelled) return;
        const cfg = appStore.getState().config;
        const name = appStore.getState().tables.members.find((m) => m.id === memberId)?.name;
        return api.savePushDevice({ url: cfg.url, passcode: cfg.passcode }, sub.toJSON(), memberId, deviceLabel(name)).then(() => {
          localStorage.setItem(KEY, memberId);
        });
      })
      .catch(() => {
        /* offline: try again next time */
      });
    return () => {
      cancelled = true;
    };
  }, [memberId, config.mode, config.url]);
}
