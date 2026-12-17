import { describe, it, expect, beforeEach } from 'vitest';
import { FakeStore, makeDevice, USER, type Device } from './helpers/fakeDevice';
import { isEnc } from '@/lib/me/journalCrypto';
import { LOCKED_TEXT } from '@/lib/me/vault';

const OTHER = 'member-other';

let store: FakeStore;
let dev: Device;

beforeEach(async () => {
  store = new FakeStore();
  dev = await makeDevice(store);
});

const allCommitted = () => JSON.stringify(store.commits);

describe('MemberEngine adapter', () => {
  it('only shows rows of the current member and hides deleted ones', () => {
    store.commit([
      { t: 'upsert', table: 'habits', row: { id: 'h1', user_id: USER, name: 'Mine' } },
      { t: 'upsert', table: 'habits', row: { id: 'h2', user_id: OTHER, name: 'Theirs' } },
      { t: 'upsert', table: 'habits', row: { id: 'h3', user_id: USER, name: 'Gone', deleted_at: '2026-01-01T00:00:00Z' } },
    ]);
    expect(dev.engine.rows('habits').map((h) => h.id)).toEqual(['h1']);
    expect(dev.engine.get('habits', 'h2')).toBeUndefined();
  });

  it('fills Daymark null defaults for empty cells', () => {
    store.commit([{ t: 'upsert', table: 'habits', row: { id: 'h1', user_id: USER, name: 'Read' } }]);
    const h = dev.engine.get('habits', 'h1')!;
    expect(h.deleted_at).toBeNull();
    expect(h.reminder_time ?? null).toBeNull();
  });

  it('upsert creates with owner and timestamps, then updates and bumps the version', () => {
    const created = dev.engine.upsert('habits', 'h1', { name: 'Walk' }, {});
    expect(created).toMatchObject({ id: 'h1', user_id: USER, name: 'Walk' });
    expect(created.created_at).toBeTruthy();
    const v1 = Number(created.version);
    const updated = dev.engine.upsert('habits', 'h1', { name: 'Run' });
    expect(updated.name).toBe('Run');
    expect(Number(updated.version)).toBe(v1 + 1);
    expect(store.raw('habits')).toHaveLength(1);
    expect(store.raw('habits')[0]).toMatchObject({ user_id: USER, name: 'Run' });
  });

  it('remove deletes the row from the store', () => {
    dev.engine.upsert('habits', 'h1', { name: 'Walk' }, {});
    dev.engine.remove('habits', 'h1');
    expect(dev.engine.rows('habits')).toHaveLength(0);
    expect(store.raw('habits')).toHaveLength(0);
  });

  it('notifies subscribers when the store changes', () => {
    let calls = 0;
    const off = dev.engine.subscribe(() => calls++);
    store.commit([{ t: 'upsert', table: 'habits', row: { id: 'h1', user_id: USER, name: 'A' } }]);
    off();
    expect(calls).toBeGreaterThan(0);
  });

  it('never commits private text in plain form, and reveals it again with the key', async () => {
    dev.engine.upsert('journal_entries', 'j1', { local_date: '2026-03-01', title: 'Secret title', body: 'my private body', mood: 4 }, {});
    // shown straight away from memory
    expect(dev.engine.get('journal_entries', 'j1')).toMatchObject({ title: 'Secret title', body: 'my private body' });
    await dev.engine.flush();
    expect(allCommitted()).not.toContain('my private body');
    expect(allCommitted()).not.toContain('Secret title');
    const raw = store.raw('journal_entries')[0]!;
    expect(isEnc(raw.body)).toBe(true);
    expect(raw.mood).toBe(4);                // moods stay plain so progress works
    expect(raw.local_date).toBe('2026-03-01');
    // a fresh device with the same key decrypts it
    const other = await makeDevice(store);
    other.engine.get('journal_entries', 'j1');
    await other.vault.settle();
    expect(other.engine.get('journal_entries', 'j1')).toMatchObject({ body: 'my private body' });
  });

  it('shows locked text without the key and refuses private writes while locked', async () => {
    dev.engine.upsert('journal_entries', 'j1', { local_date: '2026-03-01', body: 'hidden' }, {});
    await dev.engine.flush();
    const locked = await makeDevice(store, { locked: true });
    expect(locked.engine.get('journal_entries', 'j1')!.body).toBe(LOCKED_TEXT);
    expect(() => locked.engine.upsert('journal_entries', 'j2', { local_date: '2026-03-02', body: 'nope' }, {})).toThrow(/locked/i);
  });

  it('another member never sees this member\'s journal rows', async () => {
    dev.engine.upsert('journal_entries', 'j1', { local_date: '2026-03-01', body: 'mine only' }, {});
    await dev.engine.flush();
    const them = await makeDevice(store, { user: OTHER });
    expect(them.engine.rows('journal_entries')).toHaveLength(0);
  });
});
