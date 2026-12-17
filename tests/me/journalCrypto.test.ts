import { describe, it, expect } from 'vitest';
import {
  createLock,
  decryptText,
  encryptText,
  isEnc,
  isValidLock,
  openLock,
  validatePasscode,
} from '@/lib/me/journalCrypto';

describe('journal crypto', () => {
  it('round-trips text with the key from the passcode', async () => {
    const { lock, key } = await createLock('correct horse');
    expect(isValidLock(lock)).toBe(true);
    expect(lock.startsWith('v1.')).toBe(true);
    const c = await encryptText(key, 'Dear diary, café ☕ and 日本');
    expect(isEnc(c)).toBe(true);
    expect(c).not.toContain('diary');
    expect(await decryptText(key, c)).toBe('Dear diary, café ☕ and 日本');
    // the same text encrypts differently each time (random IV)
    expect(await encryptText(key, 'same')).not.toBe(await encryptText(key, 'same'));
    // a key re-derived from the lock opens it
    const again = await openLock(lock, 'correct horse');
    expect(again).not.toBeNull();
    expect(await decryptText(again!, c)).toBe('Dear diary, café ☕ and 日本');
  });

  it('a wrong passcode does not open the lock, and a wrong key cannot decrypt', async () => {
    const { lock, key } = await createLock('right-pass');
    expect(await openLock(lock, 'wrong-pass')).toBeNull();
    const other = await createLock('other-pass');
    const c = await encryptText(key, 'secret');
    await expect(decryptText(other.key, c)).rejects.toThrow();
  });

  it('rejects tampered cipher text and malformed locks', async () => {
    const { key } = await createLock('pass-1234');
    const c = await encryptText(key, 'secret');
    const parts = c.split('.');
    const body = parts[2]!;
    const flipped = (body[0] === 'A' ? 'B' : 'A') + body.slice(1);
    await expect(decryptText(key, [parts[0], parts[1], flipped].join('.'))).rejects.toThrow();
    expect(isValidLock('')).toBe(false);
    expect(isValidLock('v1.only')).toBe(false);
    expect(isValidLock(null)).toBe(false);
    expect(isEnc('plain text')).toBe(false);
  });

  it('asks for a reasonable passcode', () => {
    expect(validatePasscode('12')).not.toBeNull();
    expect(validatePasscode('a good passcode')).toBeNull();
  });
});
