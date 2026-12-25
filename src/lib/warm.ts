// The household's Google script sleeps when nobody uses it, and the first request after that waits a few seconds.
// Opening a camera sends it a tiny request, so it is awake by the time there is a photo to read.
import { remoteConfig } from '@/app/state';
import { api } from './api';

const EVERY = 4 * 60_000;
let last = 0;

export function warmAi(): void {
  const cfg = remoteConfig();
  if (!cfg || Date.now() - last < EVERY || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  last = Date.now();
  void api.ping(cfg).catch(() => {
    last = 0;
  });
}
