// Receipts sent with the iPhone Shortcut: from the request to the Sheet (the real Code.gs), and off the list in the app.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { inboxDoneOps, sharedPhoto, waitingPhotos } from '@/lib/inbox';
import { applyOps, invertOps, normalizeRow } from '@/lib/ops';
import { emptyTables, type InboxPhoto } from '@/lib/types';
import { fakeGoogle } from './fakeGoogle';

const src = readFileSync(resolve(__dirname, '../apps-script/Code.gs'), 'utf8');
const TOKEN = 'a'.repeat(32);
const PHOTO = Buffer.from('a receipt').toString('base64');
const RECEIPT = { kind: 'receipt', store: ' Jaya  Grocer ', total: 82.4, date: '2026-12-24' };

describe('Code.gs: a photo from the Shortcut', () => {
  let answer: unknown;
  let g: ReturnType<typeof fakeGoogle>;
  const send = (more: Record<string, unknown> = {}) => g.post({ action: 'shareMeal', token: TOKEN, image: PHOTO, time: new Date().toISOString(), ...more });
  beforeEach(() => {
    answer = RECEIPT;
    g = fakeGoogle(src, () => answer);
    g.app('setShareToken', { memberId: 'aina', token: TOKEN });
  });

  it('keeps a receipt in the Inbox, for the person whose token it is, and adds no meal', () => {
    const r = send();
    expect(r.type).toBe('text');
    expect(r.body).toBe('Receipt from Jaya Grocer, RM 82.40. Open Rumah, Money to check and save it.');
    expect(g.rows('Meals')).toHaveLength(0);
    expect(g.rows('Expenses')).toHaveLength(0);
    expect(g.rows('Inbox')).toHaveLength(1);
    expect(g.rows('Inbox')[0]).toMatchObject({ memberId: 'aina', kind: 'receipt', store: 'Jaya Grocer', total: 82.4, date: '2026-12-24' });
  });

  it('keeps the receipt photo private, and shares a meal photo as before', () => {
    send();
    expect([...g.files.values()].map((f) => f.shared)).toEqual([false]);
    answer = { kind: 'meal', mealName: 'Nasi lemak', items: [{ name: 'Nasi lemak', kcal: 640 }] };
    expect(send().body).toBe('Logged Nasi lemak, 640 kcal');
    expect([...g.files.values()].map((f) => f.shared)).toEqual([false, true]);
    expect(g.rows('Meals')).toHaveLength(1);
    expect(g.rows('Inbox')).toHaveLength(1);
  });

  it('keeps the photo when the AI is busy or cannot tell what it is', () => {
    answer = { kind: 'none' };
    expect(send().body).toMatch(/^Photo kept, but it is not clear/);
    answer = null;
    expect(send().body).toMatch(/^Photo kept, the AI is busy\. Open Rumah, Money/);
    expect(g.rows('Inbox').map((r) => r.kind)).toEqual(['photo', 'photo']);
    expect(g.rows('Meals')).toHaveLength(0);
  });

  it('leaves out a shop, total or date that makes no sense', () => {
    answer = { kind: 'receipt', store: 7, total: -3, date: '24/12/2026' };
    expect(send().body).toBe('Receipt. Open Rumah, Money to check and save it.');
    const row = g.rows('Inbox')[0]!;
    expect(row).not.toHaveProperty('store');
    expect(row).not.toHaveProperty('total');
    expect(row).not.toHaveProperty('date');
  });

  it('refuses a wrong token, and says so in words', () => {
    expect(send({ token: 'b'.repeat(32) }).body).toMatch(/did not accept this Shortcut/);
    expect(g.rows('Inbox')).toHaveLength(0);
    expect(g.files.size).toBe(0);
  });

  it('gives the photo back to the app, but only one that waits in our own folder', () => {
    send();
    const row = g.rows('Inbox')[0]!;
    expect(g.app('sharedPhoto', { id: row.id })).toEqual({ ok: true, image: PHOTO, mimeType: 'image/jpeg' });
    // The Shortcut's token opens nothing.
    expect(JSON.parse(g.post({ action: 'sharedPhoto', token: TOKEN, id: row.id }).body)).toMatchObject({ ok: false, code: 'AUTH' });
    // A made-up row pointing at another file of the Drive owner is refused.
    g.files.set('tax', { id: 'tax', name: 'tax.pdf', mime: 'application/pdf', bytes: [1], folder: 'elsewhere', shared: false });
    g.app('push', { ops: [{ t: 'upsert', table: 'inbox', row: { id: 'x', memberId: 'aina', ts: 1, kind: 'receipt', fileId: 'tax' } }] });
    expect(g.app('sharedPhoto', { id: 'x' })).toMatchObject({ ok: false });
    expect(g.app('sharedPhoto', { id: 'nope' })).toMatchObject({ ok: false });
  });

  it('reaches the app on its next sync, and leaves it once it is saved', () => {
    const before = Date.now() - 1;
    send();
    const pulled = g.app('pull', { since: before });
    const row = normalizeRow('inbox', pulled.tables.inbox[0]) as unknown as InboxPhoto;
    expect(row).toMatchObject({ memberId: 'aina', kind: 'receipt', total: 82.4 });
    expect(typeof row.ts).toBe('number');
    const after = g.app('push', { ops: [{ t: 'delete', table: 'inbox', id: row.id }], since: before });
    expect(after.deleted).toContainEqual({ table: 'inbox', id: row.id });
    expect(g.rows('Inbox')).toHaveLength(0);
  });

  it('tells the app that it takes receipts', () => {
    expect(g.app('shareStatus', { memberId: 'aina' })).toMatchObject({ ok: true, hasToken: true, receipts: true });
  });
});

describe('the waiting list in the app', () => {
  const p = (id: string, memberId: string, ts: number): InboxPhoto => ({ id, memberId, ts, kind: 'receipt', fileId: `f-${id}` });

  it('shows only my photos, newest first', () => {
    const inbox = [p('a', 'aina', 1), p('b', 'sam', 2), p('c', 'aina', 3), { ...p('d', 'aina', 4), fileId: '' }];
    expect(waitingPhotos(inbox, 'aina').map((x) => x.id)).toEqual(['c', 'a']);
    expect(waitingPhotos(undefined, 'aina')).toEqual([]);
    expect(waitingPhotos(inbox, undefined)).toEqual([]);
  });

  it('comes off the list with the save, and Undo brings it back whole', () => {
    const t = { ...emptyTables(), inbox: [p('a', 'aina', 1)] };
    const ops = inboxDoneOps(t, 'a');
    const undo = invertOps(t, ops);
    const saved = applyOps(t, ops);
    expect(saved.inbox).toEqual([]);
    expect(applyOps(saved, undo).inbox).toEqual(t.inbox);
    expect(inboxDoneOps(t, undefined)).toEqual([]);
    expect(inboxDoneOps(saved, 'a')).toEqual([]);
  });

  it('fetches a photo once, and again after a failure', async () => {
    const cfg = { url: 'https://example.test', passcode: 'x' };
    const get = vi.spyOn(api, 'sharedPhoto').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ok: true, image: PHOTO, mimeType: 'image/jpeg' });
    await expect(sharedPhoto(cfg, 'z')).rejects.toThrow('offline');
    const [one, two] = await Promise.all([sharedPhoto(cfg, 'z'), sharedPhoto(cfg, 'z')]);
    expect(one).toBe(two);
    expect(one.type).toBe('image/jpeg');
    expect(await one.text()).toBe('a receipt');
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('a late photo never brings back a meal that was undone', () => {
    const t = emptyTables();
    expect(applyOps(t, [{ t: 'upsert', table: 'meals', row: { id: 'gone', photoUrl: 'x' } }]).meals).toEqual([]);
  });
});
