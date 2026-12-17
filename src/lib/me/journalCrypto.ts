/**
 * Journal privacy: a per-member passcode turns into an AES-GCM key (PBKDF2, SHA-256).
 * Only ciphertext ever reaches the shared household Sheet.
 *
 *  - lock record (profiles.journal_lock): `v1.<saltB64>.<ivB64>.<cipherB64 of CHECK>`
 *  - encrypted field:                     `enc1.<ivB64>.<cipherB64>`
 *
 * A forgotten passcode cannot be recovered: nothing else can decrypt the text.
 */
export const PBKDF2_ITERATIONS = 210_000;
const CHECK = 'rumah-journal-check-v1';
const ENC_PREFIX = 'enc1.';

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser cannot encrypt (needs a secure https connection).');
  return s;
}

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return btoa(s);
}

export function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

export async function deriveKey(passcode: string, salt: Uint8Array<ArrayBuffer>, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(key: CryptoKey, plain: string): Promise<[string, string]> {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)));
  return [toB64(iv), toB64(ct)];
}

async function open(key: CryptoKey, ivB64: string, ctB64: string): Promise<string> {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64));
  return new TextDecoder().decode(pt);
}

export const isEnc = (v: unknown): v is string => typeof v === 'string' && v.startsWith(ENC_PREFIX);

export async function encryptText(key: CryptoKey, plain: string): Promise<string> {
  const [iv, ct] = await seal(key, plain);
  return `${ENC_PREFIX}${iv}.${ct}`;
}

/** Throws if the text was encrypted with another key or was tampered with. */
export async function decryptText(key: CryptoKey, value: string): Promise<string> {
  if (!isEnc(value)) return value;
  const [, iv, ct] = value.split('.');
  if (!iv || !ct) throw new Error('Damaged encrypted text.');
  return open(key, iv, ct);
}

export function isValidLock(lock: unknown): lock is string {
  return typeof lock === 'string' && /^v1\.[^.]+\.[^.]+\.[^.]+$/.test(lock);
}

/** Make a new lock record and its key from a passcode. */
export async function createLock(passcode: string): Promise<{ lock: string; key: CryptoKey }> {
  const salt = randomBytes(16);
  const key = await deriveKey(passcode, salt);
  const [iv, ct] = await seal(key, CHECK);
  return { lock: `v1.${toB64(salt)}.${iv}.${ct}`, key };
}

/** The key for this lock, or null when the passcode is wrong. */
export async function openLock(lock: string, passcode: string): Promise<CryptoKey | null> {
  if (!isValidLock(lock)) return null;
  const [, salt = '', iv = '', ct = ''] = lock.split('.');
  const key = await deriveKey(passcode, fromB64(salt));
  try {
    return (await open(key, iv, ct)) === CHECK ? key : null;
  } catch {
    return null;
  }
}

/** Passcode rules shown in the UI. */
export function validatePasscode(p: string): string | null {
  if (p.length < 4) return 'Use at least 4 characters.';
  if (p.length > 128) return 'That passcode is too long.';
  return null;
}
