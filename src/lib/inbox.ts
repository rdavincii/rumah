// Photos sent with the iPhone Shortcut that wait to be checked (receipts, and photos the script could not place).
// Code.gs writes the rows; saving the receipt or meal, or throwing the photo away, removes them.
import { useEffect, useState } from 'react';
import { api, type RemoteConfig } from './api';
import type { InboxPhoto, Op, Tables } from './types';

/** Which waiting photo a screen was opened with. */
export interface SentPhoto {
  /** Its row in the Inbox, removed when the meal or receipt is saved. */
  inboxId: string;
  /** When it was sent (ms): the meal or receipt gets this time unless it says otherwise. */
  at: number;
}

/** What waits for this person, newest first. */
export function waitingPhotos(inbox: readonly InboxPhoto[] | undefined, memberId: string | undefined): InboxPhoto[] {
  if (!memberId || !inbox?.length) return [];
  return inbox.filter((p) => p.memberId === memberId && p.fileId).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
}

/** Taking a photo off the list, in the same save as what was made of it, so one Undo brings both back. */
export function inboxDoneOps(tables: Pick<Tables, 'inbox'>, id: string | undefined): Op[] {
  return id && (tables.inbox ?? []).some((p) => p.id === id) ? [{ t: 'delete', table: 'inbox', id }] : [];
}

function toFile(base64: string, mime: string, name: string): File {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

const loaded = new Map<string, Promise<File>>();

/** A photo this phone already has: it shows at once instead of being fetched back from Drive. */
export function rememberPhoto(id: string, photo: Blob) {
  loaded.set(id, Promise.resolve(photo instanceof File ? photo : new File([photo], 'photo.jpg', { type: photo.type || 'image/jpeg' })));
}

/** The photo itself. Fetched once; a failed fetch is tried again the next time it is asked for. */
export function sharedPhoto(cfg: RemoteConfig, id: string): Promise<File> {
  const had = loaded.get(id);
  if (had) return had;
  const p = api.sharedPhoto(cfg, id).then((r) => toFile(r.image, r.mimeType || 'image/jpeg', 'shared.jpg'));
  loaded.set(id, p);
  p.catch(() => loaded.delete(id));
  return p;
}

/** The photo as an address for an <img>. `want`: fetch it now. */
export function usePhotoUrl(cfg: RemoteConfig | null, id: string, want: boolean): { url: string | null; error: string | null; again: () => void } {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const at = cfg?.url;
  useEffect(() => {
    if (!want || !cfg) return;
    let live = true;
    let made: string | null = null;
    setError(null);
    sharedPhoto(cfg, id).then(
      (f) => {
        if (live) setUrl((made = URL.createObjectURL(f)));
      },
      (e: Error) => {
        if (live) setError(e.message || 'No answer');
      },
    );
    return () => {
      live = false;
      setUrl(null);
      if (made) URL.revokeObjectURL(made);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, want, at, round]);
  return { url, error, again: () => setRound((n) => n + 1) };
}
