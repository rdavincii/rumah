// Optional personal API keys live in this browser only (never synced to the Sheet).
export type KeyName = 'fdc';
const k = (n: KeyName) => 'rumah:key:' + n;

export function getKey(n: KeyName): string {
  try {
    return globalThis.localStorage?.getItem(k(n)) ?? '';
  } catch {
    return '';
  }
}
export function setKey(n: KeyName, v: string) {
  try {
    if (v.trim()) localStorage.setItem(k(n), v.trim());
    else localStorage.removeItem(k(n));
  } catch {
    /* private mode */
  }
}
