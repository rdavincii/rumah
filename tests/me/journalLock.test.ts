import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStore, makeDevice, type Device } from './helpers/fakeDevice';
import { isEnc } from '@/lib/me/journalCrypto';
import {
  changeJournalPasscode,
  hasJournalPasscode,
  lockJournal,
  setJournalPasscode,
  unlockJournal,
} from '@/lib/me/journalLock';

let store: FakeStore;
let dev: Device;

beforeEach(async () => {
  store = new FakeStore();
  dev = await makeDevice(store, { locked: true });
});

describe('journal passcode', () => {
  it('setting a passcode encrypts older plain entries and unlocks', async () => {
    // an older plain-text entry (e.g. written before the passcode existed)
    store.commit([{ t: 'upsert', table: 'journal_entries', row: { id: 'j1', user_id: dev.engine.userId, local_date: '2026-01-01', body: 'old plain' } }]);
    expect(hasJournalPasscode(dev.engine)).toBe(false);
    await setJournalPasscode(dev.engine, 'first-pass');
    expect(hasJournalPasscode(dev.engine)).toBe(true);
    expect(dev.vault.unlocked()).toBe(true);
    const raw = store.raw('journal_entries')[0]!;
    expect(isEnc(raw.body)).toBe(true);
    dev.engine.get('journal_entries', 'j1');
    await dev.vault.settle();
    expect(dev.engine.get('journal_entries', 'j1')!.body).toBe('old plain');
    await expect(setJournalPasscode(dev.engine, 'again')).rejects.toThrow();
  });

  it('unlocks only with the right passcode', async () => {
    await setJournalPasscode(dev.engine, 'first-pass');
    lockJournal(dev.engine);
    expect(dev.vault.unlocked()).toBe(false);
    expect(await unlockJournal(dev.engine, 'wrong-pass')).toBe(false);
    expect(dev.vault.unlocked()).toBe(false);
    expect(await unlockJournal(dev.engine, 'first-pass')).toBe(true);
    expect(dev.vault.unlocked()).toBe(true);
  });

  it('changing the passcode re-encrypts everything', async () => {
    await setJournalPasscode(dev.engine, 'first-pass');
    dev.engine.upsert('journal_entries', 'j2', { local_date: '2026-01-02', body: 'new entry' }, {});
    await dev.engine.flush();
    const before = String(store.raw('journal_entries').find((r) => r.id === 'j2')!.body);
    expect(await changeJournalPasscode(dev.engine, 'bad', 'second-pass')).toBe(false);
    expect(await changeJournalPasscode(dev.engine, 'first-pass', 'second-pass')).toBe(true);
    const after = String(store.raw('journal_entries').find((r) => r.id === 'j2')!.body);
    expect(isEnc(after)).toBe(true);
    expect(after).not.toBe(before);
    lockJournal(dev.engine);
    expect(await unlockJournal(dev.engine, 'first-pass')).toBe(false);
    expect(await unlockJournal(dev.engine, 'second-pass')).toBe(true);
    dev.engine.get('journal_entries', 'j2');
    await dev.vault.settle();
    expect(dev.engine.get('journal_entries', 'j2')!.body).toBe('new entry');
  });
});
