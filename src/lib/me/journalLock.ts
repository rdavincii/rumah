/**
 * Journal passcode: set, unlock, change. The key lives only in memory (MemberVault).
 */
import type { Op } from '@/lib/types';
import type { MemberEngine } from './engine';
import { PRIVATE_FIELDS, PRIVATE_TABLES } from './engine';
import { createLock, decryptText, encryptText, isEnc, isValidLock, openLock } from './journalCrypto';

export function journalLock(engine: MemberEngine): string | null {
  const l = engine.get('profiles', engine.userId)?.journal_lock;
  return isValidLock(l) ? l : null;
}

export const hasJournalPasscode = (engine: MemberEngine) => journalLock(engine) !== null;

/** Re-encrypt every private field of this member with `newKey` (decrypting with `oldKey` first). */
async function reencryptOps(engine: MemberEngine, oldKey: CryptoKey | null, newKey: CryptoKey): Promise<Op[]> {
  const ops: Op[] = [];
  for (const table of PRIVATE_TABLES) {
    for (const raw of engine.rawRows(table)) {
      const row: Record<string, unknown> & { id: string } = { id: String(raw.id) };
      for (const f of PRIVATE_FIELDS[table] ?? []) {
        const v = raw[f];
        if (typeof v !== 'string' || v === '') continue;
        let plain = v;
        if (isEnc(v)) {
          if (!oldKey) continue;
          try {
            plain = await decryptText(oldKey, v);
          } catch {
            continue; // cannot read it with the old key: leave it as it is
          }
        }
        row[f] = await encryptText(newKey, plain);
      }
      if (Object.keys(row).length > 1) ops.push({ t: 'upsert', table, row });
    }
  }
  return ops;
}

/** First-time setup. Any older plain-text entries get encrypted too. */
export async function setJournalPasscode(engine: MemberEngine, passcode: string): Promise<void> {
  if (journalLock(engine)) throw new Error('A journal passcode is already set.');
  const { lock, key } = await createLock(passcode);
  const ops = await reencryptOps(engine, null, key);
  engine.upsert('profiles', engine.userId, { journal_lock: lock });
  if (ops.length) engine.commitRaw(ops);
  engine.vault?.setKey(key);
}

/** Returns false when the passcode is wrong. */
export async function unlockJournal(engine: MemberEngine, passcode: string): Promise<boolean> {
  const lock = journalLock(engine);
  if (!lock) return false;
  const key = await openLock(lock, passcode);
  if (!key) return false;
  engine.vault?.setKey(key);
  return true;
}

export function lockJournal(engine: MemberEngine): void {
  engine.vault?.lock();
}

/** Change the passcode and re-encrypt everything in one batch. Returns false when the old passcode is wrong. */
export async function changeJournalPasscode(engine: MemberEngine, oldPass: string, newPass: string): Promise<boolean> {
  const lock = journalLock(engine);
  if (!lock) return false;
  await engine.flush();
  const oldKey = await openLock(lock, oldPass);
  if (!oldKey) return false;
  const next = await createLock(newPass);
  const ops = await reencryptOps(engine, oldKey, next.key);
  const prof = engine.rawRows('profiles')[0];
  const now = new Date().toISOString();
  ops.push({ t: 'upsert', table: 'profiles', row: { id: engine.userId, journal_lock: next.lock, updated_at: now, version: Number(prof?.version ?? 0) + 1 } });
  engine.commitRaw(ops);
  engine.vault?.setKey(next.key);
  return true;
}
