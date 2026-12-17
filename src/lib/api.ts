// Client for the Google Apps Script web app (apps-script/Code.gs).
//
// Requests are POSTed as text/plain so the browser treats them as "simple"
// requests and skips the CORS preflight, which Apps Script cannot answer.
import type { Op } from './types';
import type { ParsedReceipt } from './receipt';
import type { ReminderRow } from './reminders';
import type { PullResult } from './store';

export interface RemoteConfig {
  url: string;
  passcode: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly kind: 'auth' | 'network' | 'server',
  ) {
    super(message);
  }
}

async function call<T>(
  cfg: RemoteConfig,
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs?: number,
): Promise<T> {
  let res: Response;
  const ctrl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : undefined;
  try {
    res = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, passcode: cfg.passcode, ...payload }),
      redirect: 'follow',
      signal: ctrl.signal,
    });
  } catch {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      throw new ApiError(
        action === 'uploadPhoto'
          ? `Photo upload took longer than ${Math.round(timeoutMs! / 1000)} s. Try again.`
          : action === 'parseReceipt' || action === 'identifyProduct' || action === 'ai'
            ? `Gemini took longer than ${Math.round(timeoutMs! / 1000)} s. Try again, or type it in.`
            : `Google Sheets took longer than ${Math.round(timeoutMs! / 1000)} s. Try again.`,
        'network',
      );
    }
    throw new ApiError('Cannot reach Google Sheets. Check your connection.', 'network');
  }
  clearTimeout(timer);
  const text = await res.text();
  let data: { ok?: boolean; error?: string; code?: string } & Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError(
      'Unexpected response from Apps Script. Check the web app URL and that access is set to "Anyone".',
      'server',
    );
  }
  if (!data.ok) {
    throw new ApiError(data.error || 'Apps Script error', data.code === 'AUTH' ? 'auth' : 'server');
  }
  return data as T;
}

export const api = {
  ping: (cfg: RemoteConfig) => call<{ ok: true; sheetName: string; hasGemini: boolean }>(cfg, 'ping'),
  pull: (cfg: RemoteConfig, since?: number) => call<{ ok: true } & PullResult>(cfg, 'pull', { since }),
  push: (cfg: RemoteConfig, ops: Op[], since?: number) => call<{ ok: true } & PullResult>(cfg, 'push', { ops, since }),
  /**
   * General Gemini call through the Sheet (the key never reaches the browser).
   * `schema` is a Gemini response schema; the parsed JSON reply is returned.
   */
  ai: <T = unknown>(
    cfg: RemoteConfig,
    req: { prompt: string; schema: Record<string, unknown>; image?: string; mimeType?: string; level?: 'minimal' | 'low' | 'medium' },
  ) => call<{ ok: true; result: T }>(cfg, 'ai', req, 90_000).then((r) => r.result),
  parseReceipt: (cfg: RemoteConfig, image: string, mimeType: string) =>
    call<{ ok: true; receipt: ParsedReceipt }>(cfg, 'parseReceipt', { image, mimeType }, 90_000),
  identifyProduct: (cfg: RemoteConfig, image: string, mimeType: string) =>
    call<{ ok: true; product: { name: string; brand?: string; size?: string; category: string } }>(
      cfg,
      'identifyProduct',
      { image, mimeType },
      60_000,
    ),
  /** Save a photo to the "Rumah Photos" Drive folder; returns an image URL anyone with the link can view. */
  uploadPhoto: (cfg: RemoteConfig, image: string, mimeType: string, name: string) =>
    call<{ ok: true; url: string; fileId: string }>(cfg, 'uploadPhoto', { image, mimeType, name }, 60_000),
  getNotify: (cfg: RemoteConfig) => call<{ ok: true; notify: NotifySettings }>(cfg, 'getNotify'),
  setNotify: (cfg: RemoteConfig, notify: Partial<Pick<NotifySettings, 'enabled' | 'hour' | 'kinds'>>) =>
    call<{ ok: true; notify: NotifySettings }>(cfg, 'setNotify', { notify }, 30_000),
  /** Register this phone's push subscription with the Sheet. */
  savePushDevice: (cfg: RemoteConfig, subscription: PushSubscriptionJSON, memberId: string | undefined, label: string) =>
    call<{ ok: true; id: string; notify: NotifySettings }>(cfg, 'savePushDevice', { subscription, memberId, label }, 30_000),
  removePushDevice: (cfg: RemoteConfig, endpoint: string) =>
    call<{ ok: true; notify: NotifySettings }>(cfg, 'removePushDevice', { endpoint }, 30_000),
  /** Send today's reminder now, to one device (endpoint) or all. */
  testNotify: (cfg: RemoteConfig, endpoint?: string) =>
    call<{ ok: true; title: string; sent: number; failed: number; errors?: string[] }>(cfg, 'testNotify', { endpoint }, 45_000),
  saveForecast: (cfg: RemoteConfig, rows: ReminderRow[]) => call<{ ok: true }>(cfg, 'saveForecast', { rows }, 30_000),
};

/** Daily reminder settings stored in the Sheet. */
export type NotifyKind = 'shopping' | 'chores' | 'expiring' | 'personal';

export interface NotifySettings {
  enabled: boolean;
  /** Hour of day (0-23) in the Sheet's time zone. */
  hour: number;
  /** What the reminder includes. Missing on an older Code.gs (= everything). */
  kinds?: NotifyKind[];
  /** The Sheet's VAPID public key (base64url), used to subscribe this device. */
  publicKey: string;
  devices: { id: string; memberId: string; label: string; createdAt: string }[];
}
