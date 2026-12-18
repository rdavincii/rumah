// Pure helpers for hold-to-talk voice logging (no DOM, so they can be unit tested).

/** Releases shorter than this are treated as a tap: show "Hold to talk" instead of recording. */
export const HOLD_MIN_MS = 300;
/** Recording stops by itself after this long. */
export const MAX_CLIP_MS = 60_000;
/** Recordings bigger than this are not sent for transcription (Apps Script / Groq limits). */
export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
/** Slide the finger this far up (px) to cancel. */
export const CANCEL_UP_PX = 70;
/** ...or this far sideways. */
export const CANCEL_SIDE_PX = 110;

/** Formats the clip timer, e.g. 5_300 -> "0:05". */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** MediaRecorder types to try, best first. iOS Safari records audio/mp4 (AAC); Chrome records webm/opus. */
export const MIME_CANDIDATES = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/aac'];

/** First supported recorder type, or '' to let the browser pick its default. */
export function pickMimeType(isSupported: ((t: string) => boolean) | undefined): string {
  if (!isSupported) return '';
  for (const t of MIME_CANDIDATES) {
    try {
      if (isSupported(t)) return t;
    } catch {
      /* some browsers throw for odd strings */
    }
  }
  return '';
}

/** "audio/webm;codecs=opus" -> "audio/webm". Unknown/empty -> audio/mp4 (what iOS gives). */
export function baseMime(mime: string | undefined | null): string {
  const m = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  return m.startsWith('audio/') || m.startsWith('video/') ? m.replace(/^video\//, 'audio/') : 'audio/mp4';
}

export type ReleaseOutcome = 'finish' | 'too-short' | 'cancel';

/** What a release means: slid away = cancel, a quick tap = too short, otherwise finish. */
export function releaseOutcome(heldMs: number, cancelArmed: boolean): ReleaseOutcome {
  if (cancelArmed) return 'cancel';
  if (heldMs < HOLD_MIN_MS) return 'too-short';
  return 'finish';
}

/** True when the finger has slid up (or far sideways) from where it started. */
export function isCancelGesture(dx: number, dy: number): boolean {
  return dy <= -CANCEL_UP_PX || Math.abs(dx) >= CANCEL_SIDE_PX;
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * Joins transcript pieces, skipping overlap. iOS sometimes restarts recognition and
 * re-sends everything heard so far, so "a b" + "a b c" -> "a b c", not "a b a b c".
 */
export function mergeTranscript(before: string, next: string): string {
  const a = clean(before);
  const b = clean(next);
  if (!a) return b;
  if (!b) return a;
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  if (lb === la || lb.startsWith(la + ' ')) return b;
  if (la.endsWith(' ' + lb) && lb.includes(' ')) return a;
  // Partial overlap: the end of `a` repeats as the start of `b` (2+ whole words, so "teh" + "teh tarik" style repeats are kept).
  const aw = a.split(' ');
  const bw = b.split(' ');
  for (let n = Math.min(aw.length, bw.length); n > 1; n--) {
    if (aw.slice(-n).join(' ').toLowerCase() === bw.slice(0, n).join(' ').toLowerCase()) return [...aw, ...bw.slice(n)].join(' ');
  }
  return `${a} ${b}`;
}

/** Splits a recognition result list into confirmed (final) text and still-changing (interim) text. */
export function splitResults(results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>): { final: string; interim: string } {
  let final = '';
  let interim = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i]!;
    if (r.isFinal) final = mergeTranscript(final, r[0].transcript);
    else interim = clean(`${interim} ${r[0].transcript}`);
  }
  return { final, interim };
}

/** Text to show live: earlier sessions + this session's final + interim words. */
export function liveText(committed: string, final: string, interim: string): string {
  return mergeTranscript(mergeTranscript(committed, final), interim);
}

/** The better transcript wins: Whisper if it returned something, else what the phone heard live. */
export function chooseTranscript(live: string, whisper: string | null | undefined): string {
  const w = clean(whisper ?? '');
  return w || clean(live);
}

/** Recognition languages to try in order. Malay (Malaysia) handles Manglish best; fall back to English. */
export function langCandidates(pref?: string | null): string[] {
  const order = pref === 'en-MY' ? ['en-MY', 'ms-MY', 'en-US'] : ['ms-MY', 'en-MY', 'en-US'];
  return pref && !order.includes(pref) ? [pref, ...order] : order;
}

/** Extra Whisper vocabulary from the user's own food names (short, comma separated, capped). */
export function whisperHint(names: string[], maxChars = 300): string {
  const out: string[] = [];
  let len = 0;
  for (const raw of names) {
    const n = clean(raw);
    if (!n || out.some((o) => o.toLowerCase() === n.toLowerCase())) continue;
    if (len + n.length + 2 > maxChars) break;
    out.push(n);
    len += n.length + 2;
  }
  return out.join(', ');
}
