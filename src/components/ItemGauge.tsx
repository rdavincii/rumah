// How much is left of an item, drawn as the item: its shape on the shelf, its own photo in dots when it is opened.
import { useEffect, useMemo, useState } from 'react';
import { dotPath, litCount, type Cell } from '@/lib/dots';
import { boxRatio, brightness, cutOut, fitInside, readableUrl } from '@/lib/dotPhoto';
import { SHAPE_COLS, SHAPE_ROWS, shapeCells, shapeOf, type ShapeName } from '@/lib/shapes';
import type { Item } from '@/lib/types';
import { useCountTo } from './Count';
import { Gauge, TONE, type Tone } from './Dots';
import { cx } from './ui';

export function ShapeGauge({ shape, fill = 1, tone = 'lit', live, className }: { shape: ShapeName; fill?: number; tone?: Tone; live?: boolean; className?: string }) {
  return <Gauge cells={shapeCells(shape)} cols={SHAPE_COLS} rows={SHAPE_ROWS} dot={0.8} fill={fill} tone={tone} live={live} className={className} />;
}

/** About this many dots in a photo: enough to read a label, few enough to stay quick. */
const DOTS = 1500;
/** Dots come in four sizes: that is enough to see a label, and keeps the drawing to a few paths. */
const SIZES = [0.42, 0.6, 0.76, 0.92] as const;

export interface PhotoDots {
  cols: number;
  rows: number;
  /** One list of dots per size, smallest first. */
  bySize: Cell[][];
  /** First and last row with anything in it. */
  top: number;
  bottom: number;
}

/** Dots of a photo from its pixels. Null when there is too little to see. */
export function dotsFromPixels(rgba: ArrayLike<number>, cols: number, rows: number): PhotoDots | null {
  const mask = cutOut(rgba, cols, rows);
  const lum = brightness(rgba);
  const bySize: Cell[][] = SIZES.map(() => []);
  let top = rows;
  let bottom = -1;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (mask ? !mask[i] : rgba[i * 4 + 3]! < 40) continue;
      // Without a cut-out the dark parts of the photo are left as gaps.
      if (!mask && lum[i]! < 0.08) continue;
      bySize[Math.min(3, Math.floor(lum[i]! * 4))]!.push([x, y]);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  return bottom - top < 6 ? null : { cols, rows, bySize, top, bottom };
}

const cache = new Map<string, Promise<PhotoDots | null>>();

function readPhoto(url: string): Promise<PhotoDots | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        if (!img.naturalWidth) return resolve(null);
        const ratio = boxRatio(img.naturalWidth, img.naturalHeight);
        const rows = Math.round(Math.sqrt(DOTS / ratio));
        const cols = Math.round(rows * ratio);
        const c = document.createElement('canvas');
        c.width = cols;
        c.height = rows;
        const g = c.getContext('2d', { willReadFrequently: true });
        if (!g) return resolve(null);
        const at = fitInside(img.naturalWidth, img.naturalHeight, cols, rows);
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, at.x * cols, at.y * rows, at.w * cols, at.h * rows);
        resolve(dotsFromPixels(g.getImageData(0, 0, cols, rows).data, cols, rows));
      } catch {
        resolve(null); // the photo's site does not allow reading its pixels
      }
    };
    img.src = readableUrl(url);
  });
}

/** The item's photo as dots, once it has loaded. Null: no photo, or it cannot be read. */
function usePhotoDots(url: string | undefined): PhotoDots | null {
  const [dots, setDots] = useState<{ url: string; dots: PhotoDots | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let on = true;
    let p = cache.get(url);
    if (!p) cache.set(url, (p = readPhoto(url)));
    void p.then((d) => on && setDots({ url, dots: d }));
    return () => {
      on = false;
    };
  }, [url]);
  return url && dots?.url === url ? dots.dots : null;
}

/** The photo in dots, lit up to its level. */
function PhotoGauge({ dots, fill, tone, live }: { dots: PhotoDots; fill: number; tone: Tone; live?: boolean }) {
  const eased = useCountTo(fill);
  const paths = useMemo(() => dots.bySize.map(dotPath), [dots]);
  const high = dots.bottom - dots.top + 1;
  const lit = litCount(live ? fill : eased, high);
  const cut = (dots.bottom + 1 - lit) / dots.rows;
  const draw = paths.map((d, i) => d && <path key={i} d={d} strokeWidth={SIZES[i]} />);
  const box = { viewBox: `0 0 ${dots.cols} ${dots.rows}`, fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' as const };
  return (
    <span className="animate-fade relative block w-full" style={{ aspectRatio: `${dots.cols} / ${dots.rows}` }} aria-hidden="true">
      <svg {...box} className="absolute inset-0 size-full text-dot">
        {draw}
      </svg>
      <svg {...box} className={cx('absolute inset-0 size-full transition-colors duration-(--duration-base)', TONE[tone])} style={{ clipPath: `inset(${cut * 100}% 0 0 0)` }}>
        {draw}
      </svg>
    </span>
  );
}

/** The big picture of an opened item: its photo in dots, or its shape when it has no photo that can be read. */
export function ItemPicture({ item, fill, tone, live }: { item: Item; fill: number; tone: Tone; live?: boolean }) {
  const dots = usePhotoDots(item.imageUrl);
  if (dots) return <PhotoGauge dots={dots} fill={fill} tone={tone} live={live} />;
  return <ShapeGauge shape={shapeOf(item)} fill={fill} tone={tone} live={live} className="w-full" />;
}
