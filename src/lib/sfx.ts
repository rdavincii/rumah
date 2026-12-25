// Soft tap sounds. Every sound is made in the browser from a few short tones and a puff of noise,
// so there is nothing to download and nothing to pay for. They follow the phone's silent switch.
import { useSyncExternalStore } from 'react';

export type Sfx =
  | 'key'
  | 'tab'
  | 'switch'
  | 'step'
  | 'lit'
  | 'shutter'
  | 'save'
  | 'tick'
  | 'untick'
  | 'water'
  | 'habit'
  | 'scan'
  | 'done'
  | 'undo'
  | 'error';

/** One tap can mean several things (a tick that also saves). Only the highest of them is heard. */
export const RANK: Record<Sfx, number> = {
  key: 0, tab: 1, switch: 1, step: 2, lit: 3, shutter: 3, save: 4, tick: 5, untick: 5, water: 6, habit: 6, scan: 7, done: 8, undo: 9, error: 9,
};

/** A tone slides from one pitch to another; a puff is noise around one pitch. Times in seconds. */
export type Voice =
  | { kind: 'tone'; from: number; to: number; at: number; dur: number; vol: number }
  | { kind: 'puff'; freq: number; q: number; at: number; dur: number; vol: number };

const tone = (from: number, to: number, at: number, dur: number, vol: number): Voice => ({ kind: 'tone', from, to, at, dur, vol });
const puff = (freq: number, q: number, at: number, dur: number, vol: number): Voice => ({ kind: 'puff', freq, q, at, dur, vol });

/** What each sound is made of. `r` is 0..1 and keeps repeated sounds (keys, drops) from being identical. */
export function voices(name: Sfx, r = Math.random()): Voice[] {
  switch (name) {
    case 'key':
      return [puff(2400 + r * 900, 2, 0, 0.018, 0.16)];
    case 'tab':
      return [puff(1700, 1.2, 0, 0.03, 0.5), tone(240, 140, 0, 0.07, 0.25)];
    case 'switch':
      return [puff(2100, 1.6, 0, 0.022, 0.36), tone(330, 260, 0, 0.05, 0.12)];
    case 'step':
      return [puff(2600, 3, 0, 0.012, 0.3)];
    case 'lit':
      return [puff(2300 + r * 400, 2, 0, 0.018, 0.3), tone(520 + r * 80, 560 + r * 80, 0, 0.08, 0.1)];
    case 'shutter':
      return [puff(3200, 1.4, 0, 0.02, 0.42), puff(1500, 1.2, 0.055, 0.03, 0.36)];
    case 'save':
      return [tone(392, 392, 0, 0.22, 0.14), tone(523, 523, 0.075, 0.22, 0.14), tone(659, 659, 0.15, 0.24, 0.14)];
    case 'tick':
      return [puff(2000, 1.6, 0, 0.022, 0.42), tone(523, 523, 0.01, 0.08, 0.14), tone(784, 784, 0.07, 0.13, 0.15)];
    case 'untick':
      return [puff(1500, 1.4, 0, 0.024, 0.32), tone(440, 330, 0, 0.1, 0.12)];
    case 'water':
      return [0, 0.09, 0.2].map((at, i) => tone(330 + i * 90 + r * 60, (330 + i * 90) * 2.1, at, 0.11, 0.24));
    case 'habit':
      return [tone(523, 523, 0, 0.11, 0.17), tone(659, 659, 0.08, 0.11, 0.17), tone(988, 988, 0.16, 0.2, 0.15)];
    case 'scan':
      return [puff(3000, 2, 0, 0.02, 0.5), tone(620, 620, 0.01, 0.09, 0.22), tone(930, 930, 0.1, 0.13, 0.2)];
    case 'done':
      return [tone(523, 523, 0, 0.2, 0.15), tone(784, 784, 0.1, 0.22, 0.15), tone(1047, 1047, 0.2, 0.32, 0.13)];
    case 'undo':
      return [tone(523, 494, 0, 0.12, 0.16), tone(392, 370, 0.09, 0.16, 0.16)];
    case 'error':
      return [tone(260, 220, 0, 0.16, 0.22), tone(208, 180, 0.13, 0.2, 0.2)];
  }
}

// ---- The person's choice, kept on this phone

export type SfxVolume = 'low' | 'medium' | 'high';
export interface SfxPrefs {
  on: boolean;
  vol: SfxVolume;
}
export const DEFAULT_SFX: SfxPrefs = { on: true, vol: 'medium' };
const LOUD: Record<SfxVolume, number> = { low: 0.35, medium: 0.8, high: 1.5 };
const KEY = 'rumah.sfx';

export function parseSfxPrefs(raw: string | null | undefined): SfxPrefs {
  try {
    const o = JSON.parse(raw ?? '') as Partial<SfxPrefs> | null;
    return { on: typeof o?.on === 'boolean' ? o.on : DEFAULT_SFX.on, vol: o?.vol && Object.hasOwn(LOUD, o.vol) ? o.vol : DEFAULT_SFX.vol };
  } catch {
    return DEFAULT_SFX;
  }
}

function read(): SfxPrefs {
  try {
    return parseSfxPrefs(globalThis.localStorage?.getItem(KEY));
  } catch {
    return DEFAULT_SFX;
  }
}

let prefs = read();
const listeners = new Set<() => void>();

export function setSfxPrefs(patch: Partial<SfxPrefs>): void {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: the choice lasts until reload */
  }
  if (master) master.gain.value = LOUD[prefs.vol];
  if (!prefs.on) sleep();
  listeners.forEach((l) => l());
}

export function useSfxPrefs(): SfxPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prefs,
    () => DEFAULT_SFX,
  );
}

// ---- Playing

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let hiss: AudioBuffer | null = null;
let idle: number | undefined;
/** The microphone is open: a sound now would end up in the recording. */
let hushed = false;

type Session = { type: string };
const session = () => (navigator as unknown as { audioSession?: Session }).audioSession;

/** Browsers only allow sound that starts from a touch, so this runs on every press until it works. */
function wake(): void {
  if (!prefs.on || hushed || typeof window === 'undefined') return;
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      // "ambient" mixes with music that is already playing and obeys the silent switch.
      const s = session();
      if (s) s.type = 'ambient';
      ctx = new Ctor({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = LOUD[prefs.vol];
      master.connect(ctx.destination);
      hiss = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.1), ctx.sampleRate);
      const d = hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  } catch {
    ctx = null; // sounds are a nice-to-have
  }
}

function sleep(): void {
  window.clearTimeout(idle);
  if (ctx?.state === 'running') void ctx.suspend().catch(() => {});
}

function sound(name: Sfx): void {
  if (!ctx || !master || !hiss) return;
  const t0 = ctx.currentTime + 0.005;
  for (const v of voices(name)) {
    const g = ctx.createGain();
    const at = t0 + v.at;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(v.vol, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + v.dur + 0.004);
    g.connect(master);
    if (v.kind === 'tone') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(v.from, at);
      o.frequency.exponentialRampToValueAtTime(v.to, at + v.dur);
      o.connect(g);
      o.start(at);
      o.stop(at + v.dur + 0.02);
    } else {
      const n = ctx.createBufferSource();
      n.buffer = hiss;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = v.freq;
      f.Q.value = v.q;
      n.connect(f).connect(g);
      n.start(at);
      n.stop(at + v.dur + 0.02);
    }
  }
  // Let the phone's audio rest when nothing has sounded for a while.
  window.clearTimeout(idle);
  idle = window.setTimeout(sleep, 20_000);
}

/** Whether a sound is still wanted right after another one. */
export function wanted(name: Sfx, last: Sfx | null, ms: number): boolean {
  if (!last) return true;
  if (name === 'key') return ms >= 34 && (last === 'key' || ms >= 160);
  if (name === last) return ms >= 40;
  // A tick that saves a moment later has already said so.
  if (name === 'save' && RANK[last] > RANK.save && ms < 700) return false;
  return ms >= 140 || RANK[name] >= RANK[last];
}

let pending: Sfx | null = null;
let queued = false;
let last: Sfx | null = null;
let lastAt = -Infinity;

function flush(): void {
  queued = false;
  const name = pending;
  pending = null;
  if (!name) return;
  const now = performance.now();
  if (!wanted(name, last, now - lastAt)) return;
  last = name;
  lastAt = now;
  if (ctx?.state === 'running') sound(name);
  // Just woken by this very touch: play as soon as it is ready, unless that took too long to still belong to it.
  else if (ctx) void ctx.resume().then(() => performance.now() - now < 250 && sound(name)).catch(() => {});
}

/** Play a sound. Several in the same moment become one: the most important. */
export function play(name: Sfx): void {
  if (!prefs.on || hushed || typeof window === 'undefined') return;
  if (pending === null || RANK[name] > RANK[pending]) pending = name;
  if (queued) return;
  queued = true;
  window.setTimeout(flush, 0);
}

/** Quiet while the microphone is open. */
export function hush(on: boolean): void {
  if (hushed === on) return;
  hushed = on;
  if (typeof window === 'undefined') return;
  const s = session();
  if (s && ctx) s.type = on ? 'auto' : 'ambient';
  if (on) sleep();
}

const TYPED = new Set(['text', 'search', 'number', 'tel', 'email', 'url', 'password', '']);

/** Which sound a tap on this element makes by itself: what it says in `data-sfx`, or a click for switches, choices and things that open in place. */
export function tapSound(el: Element | null): Sfx | null {
  const hit = el?.closest('[data-sfx],[role="switch"],[role="radio"],[role="tab"],[role="checkbox"],button[aria-expanded]');
  if (!hit) return null;
  const own = hit.getAttribute('data-sfx');
  if (own === 'tick' && hit.getAttribute('aria-checked') === 'true') return 'untick';
  if (own) return Object.hasOwn(RANK, own) ? (own as Sfx) : null;
  return 'switch';
}

/** Listen for taps and typing in one place, so single buttons need no sound code of their own. */
export function startSfx(): void {
  const o = { capture: true, passive: true } as const;
  for (const e of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(e, wake, o);
  window.addEventListener(
    'click',
    (e) => {
      const s = tapSound(e.target as Element | null);
      if (s) play(s);
    },
    o,
  );
  window.addEventListener(
    'input',
    (e) => {
      const t = e.target;
      if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && TYPED.has(t.type))) play('key');
    },
    o,
  );
  document.addEventListener('visibilitychange', () => document.hidden && sleep());
}
