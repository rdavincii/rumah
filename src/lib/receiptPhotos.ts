// Photos kept with receipts. They go to the private part of the "Rumah Photos" Drive folder (no link: only the
// Sheet's script can open them again). Until one has arrived there it waits on this phone, so closing Rumah right
// after saving, or a bad connection, never loses it.
import { appStore, remoteConfig } from '@/app/state';
import { api } from './api';
import { kvGet, kvSet } from './db';
import { rememberPhoto } from './inbox';
import { startJob } from './jobs';
import { EMPTY_PHOTO, prepareImage } from './photos';
import type { InboxPhoto, Op, Receipt, Tables } from './types';

export interface KeptPhoto {
  /** The receipt it belongs to, or the row it gets on Money's "To check" list. */
  id: string;
  /** Kept to be read later: there is no receipt yet. */
  later?: { memberId: string; ts: number };
  data: string;
  mime: string;
  name: string;
  /** The Sheet it was meant for: never sent to another household. */
  url: string;
}

/** More than this only waits when the Sheet cannot take photos at all; the oldest go first. */
const MAX_WAITING = 30;
const KEY = 'keptPhotos';
/** Long side 1600: small print stays readable, under about 450 KB. */
const SIZE = { maxSide: 1600, quality: 0.72, maxBytes: 450_000 };

/** What saving the photo changes, or nothing when its receipt was undone or deleted meanwhile. */
export function keptPhotoOps(tables: Pick<Tables, 'receipts'>, p: Pick<KeptPhoto, 'id' | 'later'>, fileId: string): Op[] {
  if (p.later) return [{ t: 'upsert', table: 'inbox', row: { id: p.id, ...p.later, kind: 'receipt', fileId } satisfies InboxPhoto }];
  return tables.receipts.some((r) => r.id === p.id) ? [{ t: 'upsert', table: 'receipts', row: { id: p.id, fileId } }] : [];
}

/** Sends what waits, oldest first. A photo leaves the list only once it is safe in Drive (or no longer wanted). */
export async function sendWaiting(d: {
  load: () => Promise<KeptPhoto[]>;
  drop: (id: string) => Promise<void>;
  upload: (p: KeptPhoto) => Promise<string>;
  tables: () => Pick<Tables, 'receipts'>;
  commit: (ops: Op[]) => void;
  url: string;
}): Promise<number> {
  let sent = 0;
  let failed: unknown[] = [];
  for (const p of await d.load()) {
    if (p.url !== d.url) continue;
    if (p.later || keptPhotoOps(d.tables(), p, 'x').length) {
      let fileId: string;
      try {
        fileId = await d.upload(p);
      } catch (e) {
        // One bad photo must not hold up the others, but two in a row means the Sheet is out of reach.
        failed = [...failed, e];
        if (failed.length > 1) break;
        continue;
      }
      const ops = keptPhotoOps(d.tables(), p, fileId);
      if (ops.length) d.commit(ops);
      sent++;
    }
    await d.drop(p.id);
  }
  if (failed.length) throw failed[0];
  return sent;
}

const load = async () => (await kvGet<KeptPhoto[]>(KEY)) ?? [];
let writing: Promise<unknown> = Promise.resolve();
const change = (fn: (all: KeptPhoto[]) => KeptPhoto[]) => (writing = writing.catch(() => {}).then(async () => kvSet(KEY, fn(await load())))) as Promise<void>;

let busy: Promise<number> | null = null;
/** Send the photos that wait on this phone. Called after keeping one, when Rumah opens and when it is back online. */
export function sendKeptPhotos(): Promise<number> {
  const cfg = remoteConfig();
  if (!cfg) return Promise.resolve(0);
  const before = busy ?? Promise.resolve(0);
  const run = before
    .catch(() => 0)
    .then(() =>
      sendWaiting({
        load,
        drop: (id) => change((all) => all.filter((p) => p.id !== id)),
        upload: async (p) => (await api.keepPhoto(cfg, p.data, p.mime, p.name)).fileId,
        tables: () => appStore.getState().tables,
        commit: (ops) => appStore.commit(ops),
        url: cfg.url,
      }),
    );
  busy = run;
  void run.catch(() => {}).then(() => busy === run && (busy = null));
  return run;
}

/** Why a photo still waits, in words for a toast. */
export function waitReason(message: string): string {
  return /unknown action/i.test(message)
    ? 'The photo waits on this phone until your Sheet has the new script. Copy it in Settings, Send photos to Rumah.'
    : 'The photo waits on this phone and goes to your Drive when the connection is back.';
}

/** Keep a receipt's photo. Returns once it is safe on this phone; the upload follows in the background. */
export async function keepReceiptPhoto(file: Blob, to: { id: string; name: string; later?: KeptPhoto['later'] }, onWait: (reason: string) => void): Promise<void> {
  const cfg = remoteConfig();
  if (!cfg) return;
  const img = await prepareImage(file, SIZE.maxSide, SIZE.quality, false, SIZE.maxBytes);
  if (img.empty) throw new Error(EMPTY_PHOTO);
  rememberPhoto(to.id, file);
  const photo: KeptPhoto = { ...to, data: img.data, mime: img.mime, url: cfg.url };
  await change((all) => [...all.filter((p) => p.id !== to.id), photo].slice(-MAX_WAITING));
  startJob({
    label: 'Keeping the receipt photo',
    // Not an error to deal with: the photo is safe here and is sent again by itself.
    work: () => sendKeptPhotos().then(() => true, (e: Error) => (onWait(waitReason(e.message)), false)),
    doneLabel: (ok) => (ok ? 'Receipt photo kept' : 'Receipt photo waiting'),
  });
}

const PREF = 'rumah.keepReceiptPhoto';
/** The switch in the receipt check, remembered on this phone. On until it is turned off. */
export const keepReceiptPref = {
  get(): boolean {
    try {
      return localStorage.getItem(PREF) !== 'off';
    } catch {
      return true;
    }
  },
  set(on: boolean) {
    try {
      localStorage.setItem(PREF, on ? 'on' : 'off');
    } catch {
      /* private mode: only for this receipt */
    }
  },
};

/** The receipt behind a spend, when its photo can be shown. */
export function receiptWithPhoto(receipts: readonly Receipt[], id: string | undefined): Receipt | undefined {
  return id ? receipts.find((r) => r.id === id && r.fileId) : undefined;
}
