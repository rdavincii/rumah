// Client for the Google Apps Script web app (apps-script/Code.gs).
//
// Requests are POSTed as text/plain so the browser treats them as "simple"
// requests and skips the CORS preflight, which Apps Script cannot answer.
import type { Op, TableName } from './types';
import type { ParsedReceipt } from './receipt';

export interface RemoteConfig {
  url: string;
  passcode: string;
}

type RawTables = Partial<Record<TableName, Record<string, unknown>[]>>;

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
      throw new ApiError(`Gemini took longer than ${Math.round(timeoutMs! / 1000)} s. Try again, or type it in.`, 'network');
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
  pull: (cfg: RemoteConfig) => call<{ ok: true; tables: RawTables }>(cfg, 'pull'),
  push: (cfg: RemoteConfig, ops: Op[]) => call<{ ok: true; tables: RawTables }>(cfg, 'push', { ops }),
  parseReceipt: (cfg: RemoteConfig, image: string, mimeType: string) =>
    call<{ ok: true; receipt: ParsedReceipt }>(cfg, 'parseReceipt', { image, mimeType }, 90_000),
  identifyProduct: (cfg: RemoteConfig, image: string, mimeType: string) =>
    call<{ ok: true; product: { name: string; brand?: string; size?: string; category: string } }>(
      cfg,
      'identifyProduct',
      { image, mimeType },
      60_000,
    ),
};
