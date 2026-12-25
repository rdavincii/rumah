// The photo kept with a receipt: private in Drive, never lost on the way, never bringing back what was undone.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { applyOps } from '@/lib/ops';
import { keptPhotoOps, receiptWithPhoto, sendWaiting, waitReason, type KeptPhoto } from '@/lib/receiptPhotos';
import { planReceiptSave } from '@/lib/receiptSave';
import { emptyTables, type Op, type Receipt, type Tables } from '@/lib/types';
import { fakeGoogle } from './fakeGoogle';

const src = readFileSync(resolve(__dirname, '../apps-script/Code.gs'), 'utf8');
const URL = 'https://example.test';
const PHOTO = Buffer.from('a receipt').toString('base64');
const receipt = (id: string, over: Partial<Receipt> = {}): Receipt => ({ id, date: '2026-12-25', total: 12, itemCount: 2, ...over });
const kept = (id: string, over: Partial<KeptPhoto> = {}): KeptPhoto => ({ id, data: PHOTO, mime: 'image/jpeg', name: 'Receipt', url: URL, ...over });

function phone(waiting: KeptPhoto[], receipts: Receipt[]) {
  let list = waiting;
  let tables: Tables = { ...emptyTables(), receipts };
  const upload = vi.fn(async (p: KeptPhoto) => `file-${p.id}`);
  return {
    upload,
    left: () => list.map((p) => p.id),
    tables: () => tables,
    undo: (id: string) => void (tables = applyOps(tables, [{ t: 'delete', table: 'receipts', id }])),
    send() {
      return sendWaiting({ load: async () => list, drop: async (id) => void (list = list.filter((p) => p.id !== id)), upload, tables: () => tables, commit: (ops) => void (tables = applyOps(tables, ops)), url: URL });
    },
  };
}

describe('on the phone', () => {
  it('puts the photo on its receipt and stops waiting', async () => {
    const p = phone([kept('a')], [receipt('a')]);
    expect(await p.send()).toBe(1);
    expect(p.tables().receipts[0]).toEqual(receipt('a', { fileId: 'file-a' }));
    expect(p.left()).toEqual([]);
  });

  it('keeps waiting without a connection, and is sent the next time', async () => {
    const p = phone([kept('a'), kept('b'), kept('c')], [receipt('a'), receipt('b'), receipt('c')]);
    p.upload.mockRejectedValue(new Error('offline'));
    await expect(p.send()).rejects.toThrow('offline');
    expect(p.upload).toHaveBeenCalledTimes(2); // out of reach: the third is not tried
    expect(p.left()).toEqual(['a', 'b', 'c']);
    p.upload.mockImplementation(async (x) => `file-${x.id}`);
    expect(await p.send()).toBe(3);
    expect(p.left()).toEqual([]);
  });

  it('one photo that fails does not hold up the others', async () => {
    const p = phone([kept('a'), kept('b')], [receipt('a'), receipt('b')]);
    p.upload.mockRejectedValueOnce(new Error('bad photo'));
    await expect(p.send()).rejects.toThrow('bad photo');
    expect(p.left()).toEqual(['a']);
    expect(p.tables().receipts[1]!.fileId).toBe('file-b');
  });

  it('does not upload for a receipt that was undone, nor bring it back', async () => {
    const gone = phone([kept('a')], []);
    expect(await gone.send()).toBe(0);
    expect(gone.upload).not.toHaveBeenCalled();
    expect(gone.left()).toEqual([]);

    const p = phone([kept('a')], [receipt('a')]);
    p.upload.mockImplementation(async () => (p.undo('a'), 'file-a')); // undone while it was on its way
    await p.send();
    expect(p.tables().receipts).toEqual([]);
    expect(applyOps(emptyTables(), [{ t: 'upsert', table: 'receipts', row: { id: 'a', fileId: 'x' } }]).receipts).toEqual([]);
  });

  it('never sends a photo to another Sheet', async () => {
    const p = phone([kept('a', { url: 'https://other.test' })], [receipt('a')]);
    await p.send();
    expect(p.upload).not.toHaveBeenCalled();
    expect(p.left()).toEqual(['a']);
  });

  it('kept to check later: it goes on the To check list', async () => {
    const p = phone([kept('n', { later: { memberId: 'aina', ts: 5 } })], []);
    await p.send();
    expect(p.tables().inbox).toEqual([{ id: 'n', memberId: 'aina', ts: 5, kind: 'receipt', fileId: 'file-n' }]);
    expect(keptPhotoOps({ receipts: [] }, { id: 'n' }, 'x')).toEqual([]);
  });

  it('says what to do when the Sheet has the older script', () => {
    expect(waitReason('Unknown action: keepPhoto')).toMatch(/new script/);
    expect(waitReason('Failed to fetch')).toMatch(/connection/);
  });

  it('a receipt from the list takes its photo along in the same save', () => {
    const plan = planReceiptSave({
      lines: [{ kind: 'other', name: 'Bag', qty: 1, totalSen: 20 }] as never, store: 'Jaya', date: '2026-12-25', tz: 'Asia/Kuala_Lumpur', memberId: 'aina', scope: 'personal', category: 'Other', items: [], shopping: [], purchases: [], fileId: 'f1',
      });
    const t = applyOps(emptyTables(), plan.ops as Op[]);
    expect(receiptWithPhoto(t.receipts, plan.receiptId)?.fileId).toBe('f1');
    expect(receiptWithPhoto(t.receipts, undefined)).toBeUndefined();
    expect(receiptWithPhoto([receipt('a')], 'a')).toBeUndefined();
  });
});

describe('in Google Drive (the real Code.gs)', () => {
  const start = () => fakeGoogle(src, () => null);

  it('keeps the photo without a link and hands it back for its receipt only', () => {
    const g = start();
    const { ok, fileId } = g.app('keepPhoto', { image: PHOTO, mimeType: 'image/jpeg', name: 'Receipt Jaya' });
    expect(ok).toBe(true);
    expect(g.files.get(fileId)).toMatchObject({ shared: false });
    expect(g.app('sharedPhoto', { id: 'a' })).toMatchObject({ ok: false });
    g.app('push', { ops: [{ t: 'upsert', table: 'receipts', row: receipt('a') }, { t: 'upsert', table: 'receipts', row: { id: 'a', fileId } }] });
    expect(g.rows('Receipts')).toEqual([expect.objectContaining({ id: 'a', fileId, date: '2026-12-25' })]);
    expect(g.app('sharedPhoto', { id: 'a' })).toEqual({ ok: true, image: PHOTO, mimeType: 'image/jpeg' });
    // Without the passcode: nothing.
    expect(JSON.parse(g.post({ action: 'keepPhoto', image: PHOTO }).body)).toMatchObject({ ok: false, code: 'AUTH' });
    expect(g.files.size).toBe(1);
  });

  it('a late photo does not bring a deleted receipt back in the Sheet either', () => {
    const g = start();
    g.app('push', { ops: [{ t: 'upsert', table: 'receipts', row: receipt('a') }] });
    g.app('push', { ops: [{ t: 'delete', table: 'receipts', id: 'a' }, { t: 'upsert', table: 'receipts', row: { id: 'a', fileId: 'x' } }] });
    expect(g.rows('Receipts')).toEqual([]);
  });
});
