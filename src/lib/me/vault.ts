/**
 * Holds one member's journal key in memory (never stored) and a cache of decrypted text.
 * Decryption is async, so reveal() answers from the cache and decrypts in the background;
 * listeners re-render when the plain text is ready.
 */
import { decryptText, encryptText, isEnc } from './journalCrypto';

/** Shown in place of private text that is locked or still being decrypted. */
export const LOCKED_TEXT = '•••';
const DAMAGED_TEXT = '[This text could not be unlocked]';

export class MemberVault {
  private key: CryptoKey | null = null;
  private cache = new Map<string, string>();
  private inflight = new Map<string, Promise<void>>();
  private listeners = new Set<() => void>();
  private bumpQueued = false;
  /** Changes whenever revealed text may differ (key change or a decrypt finished). */
  version = 0;

  constructor(readonly memberId: string) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private bump(now = false) {
    if (now) {
      this.version++;
      this.listeners.forEach((l) => l());
      return;
    }
    if (this.bumpQueued) return;
    this.bumpQueued = true;
    setTimeout(() => {
      this.bumpQueued = false;
      this.bump(true);
    }, 0);
  }

  unlocked(): boolean {
    return this.key !== null;
  }

  /** The current key (null when locked). */
  currentKey(): CryptoKey | null {
    return this.key;
  }

  setKey(key: CryptoKey | null): void {
    if (key === this.key) return;
    this.key = key;
    this.cache.clear();
    this.inflight.clear();
    this.bump(true);
  }

  lock(): void {
    this.setKey(null);
  }

  /** Plain text for a stored value (cipher or legacy plain text). */
  reveal(value: string): string {
    if (!isEnc(value)) return value;
    const hit = this.cache.get(value);
    if (hit !== undefined) return hit;
    const key = this.key;
    if (!key) return LOCKED_TEXT;
    if (!this.inflight.has(value)) {
      const p = decryptText(key, value)
        .then((plain) => plain, () => DAMAGED_TEXT)
        .then((plain) => {
          if (this.key !== key) return;
          this.cache.set(value, plain);
          this.inflight.delete(value);
          this.bump();
        });
      this.inflight.set(value, p);
    }
    return LOCKED_TEXT;
  }

  /** Remember a cipher we made ourselves, so it shows without a round trip. */
  remember(cipher: string, plain: string): void {
    this.cache.set(cipher, plain);
  }

  async encrypt(plain: string): Promise<string> {
    const key = this.key;
    if (!key) throw new Error('Your journal is locked.');
    const c = await encryptText(key, plain);
    if (this.key === key) this.cache.set(c, plain);
    return c;
  }

  /** Resolves when every decrypt started so far has finished (tests, re-encrypt). */
  async settle(): Promise<void> {
    while (this.inflight.size > 0) await Promise.all([...this.inflight.values()]);
    await new Promise((r) => setTimeout(r, 0));
  }
}
