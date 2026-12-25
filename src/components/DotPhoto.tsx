// A photo that turns into dots while Rumah reads it, then lights up what it found.
// The lit places are only ever ones the reader gave a real position for.
import { useEffect, useRef, useState } from 'react';
import { boxRatio, brightness, fitInside, inSpot, type Spot } from '@/lib/dotPhoto';
import { play } from '@/lib/sfx';
import { cx, motionOff } from './ui';

/** The gold line crosses the photo once in this time, then goes back and forth while the answer is on its way. */
const PASS = 1500;
const SWEEP = 1900;
const LIGHT = 280;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Time between two lights: a plate goes one by one, a long receipt runs through in under two seconds. */
export const lightStep = (n: number) => (n > 0 ? Math.min(190, 1700 / n) : 0);

type Source = HTMLImageElement | HTMLCanvasElement;
const sizeOf = (s: Source) => (s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height]) as [number, number];

interface Sheet {
  w: number;
  h: number;
  dpr: number;
  pitch: number;
  cols: number;
  rows: number;
  photo: Spot;
  /** Dot radius per place. */
  r: Float32Array;
  /** The whole picture in dots, in the normal colour and in gold. */
  plain: HTMLCanvasElement;
  gold: HTMLCanvasElement;
  hot: string;
}

function dotSheet(src: Source, w: number, ratio: number): Sheet | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cols = Math.round(w / (w < 220 ? 3.4 : 4.6));
  const pitch = w / cols;
  const rows = Math.round(cols / ratio);
  const h = rows * pitch;
  const [iw, ih] = sizeOf(src);
  const photo = fitInside(iw, ih, w, h);
  const small = document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  const g = small.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, photo.x * cols, photo.y * rows, photo.w * cols, photo.h * rows);
  const px = g.getImageData(0, 0, cols, rows).data;
  const lum = brightness(px);
  const css = getComputedStyle(document.documentElement);
  const dark = document.documentElement.classList.contains('dark');
  const r = new Float32Array(cols * rows);
  for (let i = 0; i < r.length; i++) {
    // White dots on the dark board show the light parts, ink dots on the light one show the dark parts.
    const b = px[i * 4 + 3]! < 40 ? 0 : dark ? lum[i]! : 1 - lum[i]!;
    r[i] = pitch * 0.48 * Math.sqrt(b);
  }
  const paint = (colour: string) => {
    const c = document.createElement('canvas');
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const x = c.getContext('2d')!;
    x.scale(dpr, dpr);
    const dots = (fill: string, size: (i: number) => number) => {
      x.fillStyle = fill;
      x.beginPath();
      for (let i = 0; i < r.length; i++) {
        const s = size(i);
        if (s < 0.25) continue;
        const cx0 = ((i % cols) + 0.5) * pitch;
        const cy0 = (Math.floor(i / cols) + 0.5) * pitch;
        x.moveTo(cx0 + s, cy0);
        x.arc(cx0, cy0, s, 0, 7);
      }
      x.fill();
    };
    dots(css.getPropertyValue('--dot'), () => pitch * 0.2);
    dots(colour, (i) => r[i]!);
    return c;
  };
  return { w, h, dpr, pitch, cols, rows, photo, r, plain: paint(css.getPropertyValue('--lit')), gold: paint(css.getPropertyValue('--hot')), hot: css.getPropertyValue('--hot') };
}

/** The dots of one found thing, with how far each is from its middle (so it lights from the inside out). */
function spotDots(s: Sheet, spot: Spot, round: boolean): { x: number; y: number; r: number; at: number }[] {
  const on: Spot = { x: s.photo.x + spot.x * s.photo.w, y: s.photo.y + spot.y * s.photo.h, w: spot.w * s.photo.w, h: spot.h * s.photo.h };
  const out: { x: number; y: number; r: number; at: number }[] = [];
  const mx = on.x + on.w / 2;
  const my = on.y + on.h / 2;
  for (let y = 0; y < s.rows; y++)
    for (let x = 0; x < s.cols; x++) {
      const u = (x + 0.5) / s.cols;
      const v = (y + 0.5) / s.rows;
      if (!inSpot(on, u, v, round)) continue;
      const at = round ? Math.hypot((u - mx) / (on.w / 2 || 1), (v - my) / (on.h / 2 || 1)) : (u - on.x) / (on.w || 1);
      out.push({ x: (x + 0.5) * s.pitch, y: (y + 0.5) * s.pitch, r: Math.max(s.r[y * s.cols + x]!, s.pitch * 0.34), at });
    }
  return out;
}

export function DotPhoto({
  src, alt, mode, spots, round = false, active, quiet, onSpot, onLit, className, maxHeight,
}: {
  /** An address, the photo itself, or a picture already drawn. */
  src: string | Blob | HTMLCanvasElement | null | undefined;
  alt: string;
  /** `read`: a gold line turns the photo into dots and keeps passing. `found`: in dots from the start, and what was found lights up. */
  mode: 'read' | 'found';
  /** Where each found thing is in the photo; null for one without a known place. */
  spots?: readonly (Spot | null)[];
  round?: boolean;
  /** Only this one stays gold (its row is open). */
  active?: number | null;
  quiet?: boolean;
  onSpot?: (i: number) => void;
  /** Everything found is lit (at once when nothing has to move). */
  onLit?: () => void;
  className?: string;
  maxHeight?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<Source | null>(() => (src instanceof HTMLCanvasElement ? src : null));
  const [width, setWidth] = useState(0);
  const [plain, setPlain] = useState(false);
  /** Lit once: opening a row later does not run the lights again. */
  const shown = useRef(false);
  const lit = useRef(onLit);
  lit.current = onLit;

  useEffect(() => {
    shown.current = false;
    if (!src || src instanceof HTMLCanvasElement) {
      setSource(src instanceof HTMLCanvasElement ? src : null);
      return;
    }
    let on = true;
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    const img = new Image();
    img.onload = () => on && setSource(img);
    img.onerror = () => on && setSource(null);
    img.src = url;
    return () => {
      on = false;
      if (url !== src) URL.revokeObjectURL(url);
    };
  }, [src]);

  const [iw, ih] = source ? sizeOf(source) : [3, 4];
  const ratio = boxRatio(iw || 3, ih || 4);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.clientWidth));
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ratio]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || !source || width < 20 || !iw) return;
    let s: Sheet | null = null;
    try {
      s = dotSheet(source, width, ratio);
    } catch {
      /* the picture cannot be read: show it as it is */
    }
    const ctx = el.getContext('2d');
    if (!s || !ctx) {
      setPlain(true);
      return;
    }
    const sheet = s;
    el.width = sheet.plain.width;
    el.height = sheet.plain.height;
    const found = (spots ?? []).map((p) => (p ? spotDots(sheet, p, round) : []));
    const lights = found.filter((f) => f.length).length;
    const step = lightStep(lights);
    const still = motionOff();
    let raf = 0;
    let rung = 0;
    const t0 = performance.now();

    const layer = (c: CanvasImageSource, y0: number, y1: number, alpha = 1) => {
      if (y1 <= y0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, y0, sheet.w, y1 - y0);
      ctx.clip();
      ctx.globalAlpha = alpha;
      ctx.drawImage(c, 0, 0, sheet.w, sheet.h);
      ctx.restore();
    };
    const line = (y: number, down: boolean) => {
      const p = sheet.pitch;
      const row = Math.round(y / p) * p;
      const back = down ? -1 : 1;
      const band = (from: number, to: number, a: number) => layer(sheet.gold, Math.min(row + from * back * p, row + to * back * p), Math.max(row + from * back * p, row + to * back * p), a);
      band(1, 3, 0.9);
      band(3, 6, 0.5);
      band(6, 10, 0.2);
      ctx.fillStyle = sheet.hot;
      ctx.beginPath();
      for (let x = p / 2; x < sheet.w; x += p) {
        ctx.moveTo(x + p * 0.42, row);
        ctx.arc(x, row, p * 0.42, 0, 7);
      }
      ctx.fill();
    };

    const frame = (now: number) => {
      const t = now - t0;
      ctx.setTransform(sheet.dpr, 0, 0, sheet.dpr, 0, 0);
      ctx.clearRect(0, 0, sheet.w, sheet.h);
      if (mode === 'read') {
        if (still) return layer(sheet.plain, 0, sheet.h);
        if (t < PASS) {
          const y = easeInOut(t / PASS) * sheet.h;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, y, sheet.w, sheet.h);
          ctx.clip();
          ctx.drawImage(source, sheet.photo.x * sheet.w, sheet.photo.y * sheet.h, sheet.photo.w * sheet.w, sheet.photo.h * sheet.h);
          ctx.restore();
          layer(sheet.plain, 0, y);
          line(y, true);
        } else {
          const turn = (t - PASS) / SWEEP;
          const down = Math.floor(turn) % 2 === 1;
          const k = easeInOut(turn % 1);
          layer(sheet.plain, 0, sheet.h);
          line((down ? k : 1 - k) * sheet.h, down);
        }
        raf = requestAnimationFrame(frame);
        return;
      }
      // Found: everything else steps back a little so what was found stands out.
      layer(sheet.plain, 0, sheet.h, lights ? 0.42 : 1);
      ctx.fillStyle = sheet.hot;
      let nth = 0;
      let busy = false;
      for (let i = 0; i < found.length; i++) {
        const f = found[i]!;
        if (!f.length) continue;
        const k = still || shown.current ? 1 : (t - nth * step) / LIGHT;
        if (k > 0 && nth >= rung) {
          rung = nth + 1;
          // A long receipt would rattle: at most one sound every 90 ms.
          if (!still && !shown.current && !quiet && nth % Math.ceil(90 / step) === 0) play('lit');
        }
        nth++;
        if (k < 1) busy = true;
        if (k <= 0 || (active != null && active !== i)) continue;
        ctx.beginPath();
        for (const d of f) {
          const grow = Math.min(1, Math.max(0, k * 1.6 - d.at * 0.6));
          if (grow <= 0) continue;
          ctx.moveTo(d.x + d.r * grow, d.y);
          ctx.arc(d.x, d.y, d.r * grow, 0, 7);
        }
        ctx.fill();
      }
      if (busy) raf = requestAnimationFrame(frame);
      else if (!shown.current) {
        shown.current = true;
        lit.current?.();
      }
    };
    frame(t0);
    return () => cancelAnimationFrame(raf);
    // `spots` is compared by content: a new list with the same places does not start again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, width, ratio, mode, round, active, quiet, JSON.stringify(spots ?? null)]);

  const tap = (e: React.MouseEvent) => {
    if (!onSpot || !spots) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = fitInside(iw, ih, box.width, box.height);
    const x = ((e.clientX - box.left) / box.width - at.x) / at.w;
    const y = ((e.clientY - box.top) / box.height - at.y) / at.h;
    // The smallest one under the finger: an egg on the rice wins from the rice.
    const hit = spots
      .map((p, i) => ({ p, i }))
      .filter((o): o is { p: Spot; i: number } => !!o.p && inSpot(o.p, x, y, false))
      .sort((a, b) => a.p.w * a.p.h - b.p.w * b.p.h)[0];
    if (hit) onSpot(hit.i);
  };

  return (
    <div
      ref={host}
      role="img"
      aria-label={alt}
      onClick={tap}
      className={cx('relative mx-auto w-full overflow-hidden', className)}
      style={{ aspectRatio: ratio, maxWidth: maxHeight ? Math.round(maxHeight * ratio) : undefined }}
    >
      {plain && typeof src === 'string' ? <img src={src} alt="" className="size-full object-contain" /> : <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden="true" />}
    </div>
  );
}
