// "Log to Rumah": an Apple Shortcut in the iPhone share sheet that sends a photo of a meal or a receipt to the Sheet.
// iOS has no Web Share Target for home screen apps, so the Shortcut POSTs straight to Code.gs
// (action 'shareMeal') with a per-person token. These helpers are pure so they can be tested.
import type { MealType } from './food/types';

/** Shown on meal rows logged from the Shortcut until the meal is opened and saved. */
export const SHORTCUT_REVIEW_LABEL = 'From Shortcut, check it';

/** Name of the Shortcut in the share sheet. */
export const SHORTCUT_NAME = 'Log to Rumah';

/** Same split as Code.gs mealTypeAtHour_ and stockMeals mealTypeAtHour. */
export function mealTypeAtHour(h: number): MealType {
  return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 20 ? 'Snack' : 'Dinner';
}

/**
 * Meal type from the time text the Shortcut sends (mirrors Code.gs mealTypeFromTime_). Uses the clock
 * time written in the text, e.g. "2026-12-20T13:05:00+08:00" or "20 Dec 2026 at 1:05 PM", so it is the
 * phone's local time; falls back to `fallbackHour`, then noon.
 */
export function mealTypeFromTime(time: string | null | undefined, fallbackHour?: number): MealType {
  const m = /(\d{1,2}):(\d{2})(?::\d{2})?(?:\.\d+)?\s*([ap])?\.?\s*m?\b/i.exec(String(time ?? ''));
  let h = m ? Number(m[1]) : NaN;
  if (m && m[3]) h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
  if (!(h >= 0 && h <= 23)) h = Number(fallbackHour);
  if (!(h >= 0 && h <= 23)) h = 12;
  return mealTypeAtHour(h);
}

const TOKEN_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** A random URL-safe token (32 chars, 192 bits). Matches Code.gs SHARE_TOKEN_RE. */
export function newShareToken(random: (n: number) => Uint8Array = randomBytes): string {
  const bytes = random(32);
  let out = '';
  for (let i = 0; i < 32; i++) out += TOKEN_CHARS[bytes[i]! & 63];
  return out;
}

export function isShareToken(s: string | null | undefined): boolean {
  return /^[A-Za-z0-9_-]{24,128}$/.test(String(s ?? ''));
}

function randomBytes(n: number): Uint8Array {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

/** The JSON body the Shortcut sends (for the docs and the setup page). */
export function shortcutBodyExample(token: string): string {
  return JSON.stringify({ action: 'shareMeal', token, image: '<Base64 Encoded>', time: '<Current Date, ISO 8601>' }, null, 2);
}

// The token is kept on this phone (per person) so it can be copied again; the Sheet only keeps a hash.
const KEY = (memberId: string) => `rumah.shareToken.${memberId}`;

export function savedShareToken(memberId: string | undefined): string | null {
  if (!memberId) return null;
  try {
    const t = localStorage.getItem(KEY(memberId));
    return isShareToken(t) ? t : null;
  } catch {
    return null;
  }
}

export function rememberShareToken(memberId: string, token: string | null): void {
  try {
    if (token) localStorage.setItem(KEY(memberId), token);
    else localStorage.removeItem(KEY(memberId));
  } catch {
    /* private mode: the token just won't be shown again */
  }
}
