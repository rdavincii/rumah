// Client for the Google Apps Script web app (apps-script/Code.gs).
//
// Requests are POSTed as text/plain so the browser treats them as "simple"
// requests and skips the CORS preflight, which Apps Script cannot answer.
import type { Op } from './types';
import { normaliseParsedReceipt, type ParsedReceipt } from './receipt';
import type { ReminderRow } from './reminders';
import type { PullResult } from './store';

export interface RemoteConfig {
  url: string;
  passcode: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly kind: 'auth' | 'network' | 'server' | 'cancelled',
  ) {
    super(message);
  }
}

async function call<T>(
  cfg: RemoteConfig,
  action: string,
  payload: Record<string, unknown> = {},
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response;
  if (signal?.aborted) throw new ApiError('Cancelled.', 'cancelled');
  const ctrl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : undefined;
  const onCancel = () => ctrl.abort();
  signal?.addEventListener('abort', onCancel);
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
    signal?.removeEventListener('abort', onCancel);
    if (signal?.aborted) throw new ApiError('Cancelled.', 'cancelled');
    if (ctrl.signal.aborted) {
      throw new ApiError(
        action === 'uploadPhoto'
          ? `Photo upload took longer than ${Math.round(timeoutMs! / 1000)} s. Try again.`
          : action === 'parseReceipt' || action === 'identifyProduct' || action === 'ai' || action === 'transcribe'
            ? `The AI took longer than ${Math.round(timeoutMs! / 1000)} s. Try again, or type it in.`
            : `Google Sheets took longer than ${Math.round(timeoutMs! / 1000)} s. Try again.`,
        'network',
      );
    }
    throw new ApiError('Cannot reach Google Sheets. Check your connection.', 'network');
  }
  clearTimeout(timer);
  signal?.removeEventListener('abort', onCancel);
  const text = await res.text();
  if (signal?.aborted) throw new ApiError('Cancelled.', 'cancelled');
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

/**
 * Hedged AI call: if the first request hasn't answered after `delayMs` (e.g. Gemini is overloaded
 * and slow), a second "backup" request starts that skips Gemini and goes straight to the backup
 * AIs. Whichever answers first wins; it only fails when both fail.
 */
export function hedged<T>(
  run: (extra: Record<string, unknown>) => Promise<T>,
  delayMs = aiTiming(true).hedgeMs,
  signal?: AbortSignal,
  /** An answer that is not good ("nothing in this photo") only counts when no better one can still come. */
  good?: (v: T) => boolean,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false;
    let spare: { v: T } | undefined;
    if (signal) {
      if (signal.aborted) return reject(new ApiError('Cancelled.', 'cancelled'));
      signal.addEventListener('abort', () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new ApiError('Cancelled.', 'cancelled'));
      });
    }
    let backup = false;
    let pending = 0;
    let lastErr: unknown;
    const settle = (p: Promise<T>, isBackup: boolean) => {
      pending++;
      p.then(
        (v) => {
          pending--;
          if (done) return;
          if (pending > 0 && good && !good(v)) {
            spare = { v };
            return;
          }
          done = true;
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          pending--;
          if (done) return;
          // Prefer the first request's error: it tried every AI, the backup only some.
          if (!isBackup || lastErr === undefined) lastErr = e;
          if (!backup) {
            // The first request already went through the whole chain: no point in a backup.
            done = true;
            clearTimeout(timer);
            reject(e);
          } else if (pending === 0) {
            done = true;
            if (spare) resolve(spare.v);
            else reject(lastErr);
          }
        },
      );
    };
    const timer = setTimeout(() => {
      if (done) return;
      backup = true;
      settle(run({ aiSkip: ['Gemini'] }), true);
    }, delayMs);
    settle(run({}), false);
  });
}

/** Setup hint shown when no AI key is configured on the Apps Script side. */
export const AI_SETUP_HINT =
  'Add GEMINI_API_KEY (and a free GROQ_API_KEY from console.groq.com or OPENROUTER_API_KEY) in Script Properties.';

/** True when the user cancelled the request (not a failure to show as an error). */
export function isCancelled(e: unknown): boolean {
  return e instanceof ApiError ? e.kind === 'cancelled' : e instanceof DOMException && e.name === 'AbortError';
}

/**
 * Client timing for an AI request. Text answers (no photo) come from fast models (the server gives
 * up after ~20 s), so the backup request starts sooner and the wait is shorter than for photos.
 */
export function aiTiming(hasImage: boolean): { timeoutMs: number; hedgeMs: number } {
  return hasImage ? { timeoutMs: 75_000, hedgeMs: 9_000 } : { timeoutMs: 40_000, hedgeMs: 7_000 };
}

/** True when an AI error is temporary (timeout, model busy / overloaded / rate-limited), so retrying the same photo makes sense. */
export function isRetryableAiError(message: string | undefined | null): boolean {
  return /took longer|timed? ?out|busy|overload|high demand|unavailable|try again later|rate.?limit|quota|\b(429|500|502|503|504)\b|cannot reach/i.test(message ?? '');
}

/** Friendlier copy for AI scan errors (busy / timeout / missing key). */
export function friendlyAiError(message: string | undefined | null, fallback = 'Could not read the photo.'): string {
  const m = (message ?? '').trim();
  if (!m) return fallback;
  // Only a real missing-key error: the busy message also mentions GROQ_API_KEY as a tip.
  if (/(GEMINI_API_KEY|GROQ_API_KEY|GITHUB_MODELS_TOKEN)\W{0,3}(missing|not set|is not set)|no (ai|api) key/i.test(m)) return `AI scanning isn’t set up. ${AI_SETUP_HINT}`;
  if (/cannot reach/i.test(m)) return 'Can’t reach Google Sheets right now. Check your connection and try again.';
  if (isRetryableAiError(m)) return 'The AI is busy right now. Give it a moment and try again with the same photo, or type it in.';
  return m;
}

/** Apps Script can take a while on a big first load; past this the request is given up and retried. */
const SYNC_TIMEOUT_MS = 120_000;

export const api = {
  ping: (cfg: RemoteConfig) =>
    call<{ ok: true; sheetName: string; hasGemini: boolean; hasGeminiKey?: boolean; hasGemma?: boolean; hasGithub?: boolean; hasGroq?: boolean }>(
      cfg,
      'ping',
    ),
  // With a time limit: a request that never answers would otherwise block every later sync.
  pull: (cfg: RemoteConfig, since?: number) => call<{ ok: true } & PullResult>(cfg, 'pull', { since }, SYNC_TIMEOUT_MS),
  push: (cfg: RemoteConfig, ops: Op[], since?: number) => call<{ ok: true } & PullResult>(cfg, 'push', { ops, since }, SYNC_TIMEOUT_MS),
  /**
   * General Gemini call through the Sheet (the key never reaches the browser).
   * `schema` is a Gemini response schema; the parsed JSON reply is returned.
   */
  ai: <T = unknown>(
    cfg: RemoteConfig,
    req: { prompt: string; schema: Record<string, unknown>; image?: string; mimeType?: string; level?: 'minimal' | 'low' | 'medium'; /** AIs not to ask, e.g. ['Gemini Lite']. */ aiSkip?: string[] },
    opts: { signal?: AbortSignal; /** Is this answer worth stopping for? See `hedged`. */ good?: (result: T) => boolean } = {},
  ) => {
    const t = aiTiming(!!req.image);
    return hedged((x) => call<{ ok: true; result: T }>(cfg, 'ai', { ...req, ...x }, t.timeoutMs, opts.signal), t.hedgeMs, opts.signal, opts.good && ((r) => opts.good!(r.result))).then(
      (r) => r.result,
    );
  },
  parseReceipt: (cfg: RemoteConfig, image: string, mimeType: string) =>
    hedged((x) => call<{ ok: true; receipt: ParsedReceipt }>(cfg, 'parseReceipt', { image, mimeType, ...x }, 90_000), 14_000).then(
      // Tolerant read: string amounts, DD/MM dates, discount lines, older replies without the new fields.
      (r) => ({ ...r, receipt: normaliseParsedReceipt(r.receipt) }),
    ),
  identifyProduct: (cfg: RemoteConfig, image: string, mimeType: string) =>
    hedged((x) =>
      call<{ ok: true; product: { name: string; brand?: string; size?: string; category: string } }>(
        cfg,
        'identifyProduct',
        { image, mimeType, ...x },
        75_000,
      ),
    ),
  /** Save a photo to the "Rumah Photos" Drive folder; returns an image URL anyone with the link can view. */
  uploadPhoto: (cfg: RemoteConfig, image: string, mimeType: string, name: string) =>
    call<{ ok: true; url: string; fileId: string }>(cfg, 'uploadPhoto', { image, mimeType, name }, 60_000),
  /** Keep a receipt's photo in the same folder, but without a link. An older script does not know this and says so. */
  keepPhoto: (cfg: RemoteConfig, image: string, mimeType: string, name: string) =>
    call<{ ok: true; fileId: string }>(cfg, 'keepPhoto', { image, mimeType, name }, 60_000),
  /** A private photo, by its row: a receipt, or one still waiting in the Inbox. Only the script can open them. */
  sharedPhoto: (cfg: RemoteConfig, id: string) => call<{ ok: true; image: string; mimeType: string }>(cfg, 'sharedPhoto', { id }, 60_000),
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
  /** Save (or with token '' remove) this person's iPhone Shortcut token. The Sheet keeps only a hash. */
  setShareToken: (cfg: RemoteConfig, memberId: string, token: string) =>
    call<ShareStatus>(cfg, 'setShareToken', { memberId, token }, 30_000),
  shareStatus: (cfg: RemoteConfig, memberId: string) =>
    call<ShareStatus>(cfg, 'shareStatus', { memberId }, 30_000),
  /**
   * Speech to text with Groq Whisper through the Sheet (needs GROQ_API_KEY).
   * `audio` is base64 without the data: prefix. `prompt` adds vocabulary hints (e.g. the user's own foods).
   */
  transcribe: (cfg: RemoteConfig, audio: string, mimeType: string, prompt?: string) =>
    call<{ ok: true; text: string; model?: string; language?: string }>(cfg, 'transcribe', { audio, mimeType, prompt }, 45_000),
};

export interface ShareStatus {
  ok: true;
  hasToken: boolean;
  createdAt: number | null;
  /** Missing on an older Code.gs, which only knows meals. */
  receipts?: boolean;
}

/** Daily reminder settings stored in the Sheet. */
export type NotifyKind = 'shopping' | 'chores' | 'expiring' | 'personal' | 'bills';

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
