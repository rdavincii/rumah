// Hold-to-talk: press and hold to record, release to finish, slide up/away to cancel.
// While holding, the Web Speech API shows live text. In parallel MediaRecorder keeps the audio,
// which is sent to Groq Whisper (via Apps Script) on release for a more accurate transcript.
// iOS Safari may not let both use the mic at once; either one alone still works.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { api, type RemoteConfig } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { hush } from '@/lib/sfx';
import {
  MAX_AUDIO_BYTES, MAX_CLIP_MS, baseMime, chooseTranscript, isCancelGesture, langCandidates, liveText, mergeTranscript, pickMimeType,
  releaseOutcome, splitResults,
} from '@/lib/voice';

interface RecResult { 0: { transcript: string }; isFinal: boolean }
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecResult> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecCtor = new () => Recognition;

function recCtor(): RecCtor | undefined {
  const w = globalThis as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}
function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export type TalkPhase = 'idle' | 'recording' | 'improving' | 'ready';

/** Set when the Sheet can't transcribe (no GROQ_API_KEY, or Code.gs not redeployed). */
let whisperOff = false;

interface Session {
  startAt: number;
  holding: boolean;
  cancelArmed: boolean;
  x: number;
  y: number;
  // live recognition
  rec: Recognition | null;
  langs: string[];
  langIdx: number;
  restarts: number;
  committed: string;
  final: string;
  interim: string;
  liveFailed: boolean;
  recDone: Promise<void>;
  resolveRec: () => void;
  // audio
  stream: MediaStream | null;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  bytes: number;
  mime: string;
  recorderDone: Promise<void>;
  resolveRecorder: () => void;
  maxTimer: number;
}

export interface HoldToTalk {
  supported: boolean;
  phase: TalkPhase;
  /** Words heard while holding (live). */
  live: string;
  /** Editable transcript after release. */
  text: string;
  setText: (t: string) => void;
  /** Whisper's version arrived after the user had started editing. */
  improved: string | null;
  applyImproved: () => void;
  elapsed: number;
  cancelArmed: boolean;
  error: string | null;
  /** Short hint, e.g. "Hold to talk" after a quick tap. */
  hint: string | null;
  liveAvailable: boolean;
  reset: () => void;
  /** Spread on the hold button. */
  bind: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void;
    onPointerMove: (e: PointerEvent<HTMLElement>) => void;
    onPointerUp: (e: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    onKeyUp: (e: KeyboardEvent<HTMLElement>) => void;
    onContextMenu: (e: { preventDefault: () => void }) => void;
    style: { touchAction: 'none'; WebkitUserSelect: 'none'; WebkitTouchCallout: 'none' };
  };
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('Could not read the recording.'));
    r.readAsDataURL(b);
  });
}

export function useHoldToTalk(opts: {
  lang?: string | null;
  cfg: RemoteConfig | null;
  /** False when the Sheet reported no GROQ_API_KEY: skip the Whisper upload. */
  whisper?: boolean;
  /** Extra vocabulary for Whisper (e.g. the user's food names). */
  hint?: string;
  /** Called after a successful release (not on cancel / too short). */
  onFinish?: () => void;
}): HoldToTalk {
  const [phase, setPhase] = useState<TalkPhase>('idle');
  const [live, setLive] = useState('');
  const [text, setTextState] = useState('');
  const [improved, setImproved] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [cancelArmed, setCancelArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [liveAvailable, setLiveAvailable] = useState(true);
  const sess = useRef<Session | null>(null);
  const tick = useRef<number>(0);
  const edited = useRef(false);
  const textRef = useRef('');
  const gen = useRef(0);
  const o = useRef(opts);
  o.current = opts;
  const supported = !!recCtor() || canRecord();

  const setText = useCallback((t: string) => {
    edited.current = true;
    textRef.current = t;
    setTextState(t);
  }, []);
  const putText = (t: string) => {
    textRef.current = t;
    setTextState(t);
  };

  const stopTick = () => {
    window.clearInterval(tick.current);
    tick.current = 0;
  };

  function teardownAudio(s: Session) {
    s.stream?.getTracks().forEach((t) => t.stop());
    s.stream = null;
  }

  function startRecognition(s: Session) {
    const C = recCtor();
    if (!C || s.liveFailed) return s.resolveRec();
    const rec = new C();
    rec.lang = s.langs[s.langIdx]!;
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (e) => {
      const { final, interim } = splitResults(e.results);
      s.final = final;
      s.interim = interim;
      if (sess.current === s) setLive(liveText(s.committed, s.final, s.interim));
    };
    rec.onerror = (e) => {
      if (e.error === 'language-not-supported' && s.langIdx < s.langs.length - 1) {
        s.langIdx++;
        return;
      }
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // not-allowed / audio-capture (mic busy with the recorder on iOS) / network: keep recording audio only.
      s.liveFailed = true;
      if (sess.current === s) setLiveAvailable(false);
      if ((e.error === 'not-allowed' || e.error === 'service-not-allowed') && !s.recorder && !canRecord())
        setError('Microphone access was blocked. Allow it in Settings › Safari › Microphone.');
    };
    rec.onend = () => {
      s.committed = liveText(s.committed, s.final, s.interim);
      s.final = '';
      s.interim = '';
      s.rec = null;
      // iOS ends "continuous" sessions after a pause: restart while still holding.
      if (s.holding && !s.liveFailed && s.restarts < 8) {
        s.restarts++;
        try {
          startRecognition(s);
          return;
        } catch {
          /* fall through */
        }
      }
      s.resolveRec();
    };
    s.rec = rec;
    try {
      rec.start();
    } catch {
      s.rec = null;
      s.liveFailed = true;
      setLiveAvailable(false);
      s.resolveRec();
    }
  }

  async function startRecorder(s: Session) {
    const { cfg, whisper } = o.current;
    if (!cfg || whisper === false || whisperOff || !canRecord()) return s.resolveRecorder();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!s.holding || sess.current !== s) {
        stream.getTracks().forEach((t) => t.stop());
        return s.resolveRecorder();
      }
      s.stream = stream;
      const mime = pickMimeType(typeof MediaRecorder.isTypeSupported === 'function' ? (t) => MediaRecorder.isTypeSupported(t) : undefined);
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64_000 }) : new MediaRecorder(stream);
      s.mime = recorder.mimeType || mime;
      recorder.ondataavailable = (e) => {
        if (!e.data?.size) return;
        s.bytes += e.data.size;
        if (s.bytes <= MAX_AUDIO_BYTES) s.chunks.push(e.data);
      };
      recorder.onstop = () => {
        teardownAudio(s);
        s.resolveRecorder();
      };
      recorder.onerror = () => {
        teardownAudio(s);
        s.resolveRecorder();
      };
      s.recorder = recorder;
      recorder.start(1000);
    } catch (e) {
      // Permission denied or the mic is busy (speech recognition on iOS): live text only.
      if ((e as Error).name === 'NotAllowedError' && (s.liveFailed || !recCtor()))
        setError('Microphone access was blocked. Allow it in Settings › Safari › Microphone.');
      teardownAudio(s);
      s.resolveRecorder();
    }
  }

  function start(x: number, y: number) {
    if (sess.current) return;
    let resolveRec!: () => void;
    let resolveRecorder!: () => void;
    const recDone = new Promise<void>((r) => (resolveRec = r));
    const recorderDone = new Promise<void>((r) => (resolveRecorder = r));
    const s: Session = {
      startAt: performance.now(), holding: true, cancelArmed: false, x, y,
      rec: null, langs: langCandidates(o.current.lang), langIdx: 0, restarts: 0, committed: '', final: '', interim: '', liveFailed: false,
      recDone, resolveRec, stream: null, recorder: null, chunks: [], bytes: 0, mime: '', recorderDone, resolveRecorder, maxTimer: 0,
    };
    sess.current = s;
    gen.current++;
    haptic(10);
    setError(null);
    setHint(null);
    setLive('');
    setCancelArmed(false);
    setElapsed(0);
    setLiveAvailable(!!recCtor());
    setPhase('recording');
    stopTick();
    tick.current = window.setInterval(() => setElapsed(performance.now() - s.startAt), 200);
    s.maxTimer = window.setTimeout(() => void release('max'), MAX_CLIP_MS);
    hush(true);
    // Recognition first: iOS only allows it to start inside the user gesture.
    startRecognition(s);
    void startRecorder(s);
  }

  function abortSession(s: Session) {
    s.holding = false;
    window.clearTimeout(s.maxTimer);
    try {
      s.rec?.abort();
    } catch {
      /* already stopped */
    }
    s.resolveRec();
    if (s.recorder && s.recorder.state !== 'inactive') {
      s.recorder.ondataavailable = null;
      try {
        s.recorder.stop();
      } catch {
        teardownAudio(s);
      }
    } else teardownAudio(s);
    s.resolveRecorder();
  }

  async function release(reason: 'up' | 'max') {
    const s = sess.current;
    if (!s || !s.holding) return;
    stopTick();
    const held = performance.now() - s.startAt;
    const outcome = reason === 'max' ? 'finish' : releaseOutcome(held, s.cancelArmed);
    const back: TalkPhase = textRef.current.trim() ? 'ready' : 'idle';
    if (outcome !== 'finish') {
      abortSession(s);
      sess.current = null;
      setLive('');
      setCancelArmed(false);
      setPhase(back);
      if (outcome === 'too-short') {
        setHint('Hold to talk');
        window.setTimeout(() => setHint(null), 2200);
      } else haptic(8);
      return;
    }
    s.holding = false;
    window.clearTimeout(s.maxTimer);
    haptic(8);
    try {
      s.rec?.stop();
    } catch {
      s.resolveRec();
    }
    if (s.recorder && s.recorder.state !== 'inactive') {
      try {
        s.recorder.stop();
      } catch {
        s.resolveRecorder();
      }
    } else {
      teardownAudio(s);
      s.resolveRecorder();
    }
    const timeout = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    // Final words arrive a moment after stop(); don't wait forever.
    await Promise.race([Promise.all([s.recDone, s.recorderDone]), timeout(1500)]);
    if (sess.current !== s) return;
    sess.current = null;
    const heard = liveText(s.committed, s.final, s.interim);
    const before = textRef.current;
    const myGen = gen.current;
    edited.current = false;
    setImproved(null);
    putText(mergeTranscript(before, heard));
    setLive('');
    setCancelArmed(false);
    o.current.onFinish?.();

    const cfg = o.current.cfg;
    const audio = s.chunks.length && s.bytes <= MAX_AUDIO_BYTES ? new Blob(s.chunks, { type: baseMime(s.mime) }) : null;
    if (!audio || !cfg) {
      if (!heard) setError("Didn't catch that. Hold the button and speak, or type it.");
      setPhase(textRef.current.trim() ? 'ready' : 'idle');
      return;
    }
    setPhase('improving');
    try {
      const b64 = await blobToBase64(audio);
      const r = await api.transcribe(cfg, b64, baseMime(s.mime), o.current.hint);
      if (gen.current !== myGen) return;
      const best = chooseTranscript(heard, r.text);
      const merged = mergeTranscript(before, best);
      if (!edited.current) putText(merged);
      else if (best !== heard) setImproved(merged);
      if (!merged) setError("Didn't catch that. Hold the button and speak, or type it.");
    } catch (e) {
      if (gen.current !== myGen) return;
      // No Groq key / old Code.gs without `transcribe`: stop uploading for this session.
      if (/GROQ_API_KEY|Unknown action/i.test((e as Error).message ?? '')) whisperOff = true;
      // Keep the live text. Only complain if there is nothing at all.
      if (!heard) setError(`Couldn't transcribe: ${(e as Error).message || 'try again'}`);
    } finally {
      if (gen.current === myGen) setPhase(textRef.current.trim() ? 'ready' : 'idle');
    }
  }

  const reset = useCallback(() => {
    const s = sess.current;
    if (s) abortSession(s);
    sess.current = null;
    gen.current++;
    stopTick();
    edited.current = false;
    textRef.current = '';
    setTextState('');
    setImproved(null);
    setLive('');
    setError(null);
    setHint(null);
    setCancelArmed(false);
    setPhase('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Taps stay silent while the microphone is open.
  useEffect(() => {
    hush(phase === 'recording');
    return () => hush(false);
  }, [phase]);

  useEffect(
    () => () => {
      const s = sess.current;
      if (s) abortSession(s);
      sess.current = null;
      stopTick();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const bind: HoldToTalk['bind'] = {
    onPointerDown: (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* not supported */
      }
      start(e.clientX, e.clientY);
    },
    onPointerMove: (e) => {
      const s = sess.current;
      if (!s || !s.holding) return;
      const armed = isCancelGesture(e.clientX - s.x, e.clientY - s.y);
      if (armed !== s.cancelArmed) {
        s.cancelArmed = armed;
        setCancelArmed(armed);
        haptic(6);
      }
    },
    onPointerUp: () => void release('up'),
    onPointerCancel: () => void release('up'),
    onKeyDown: (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        start(0, 0);
      }
    },
    onKeyUp: (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        void release('up');
      }
    },
    onContextMenu: (e) => e.preventDefault(),
    style: { touchAction: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' },
  };

  return {
    supported, phase, live, text, setText, improved,
    applyImproved: () => {
      if (improved != null) putText(improved);
      setImproved(null);
    },
    elapsed, cancelArmed, error, hint, liveAvailable, reset, bind,
  };
}
