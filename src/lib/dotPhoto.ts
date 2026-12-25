// A photo turned into dots. The maths is pure (it only needs pixels), so it can be tested without a screen.

/** How bright each place of a grid is, 0..1, stretched so the darkest and brightest parts of the photo use the whole range. */
export function brightness(rgba: ArrayLike<number>): Float32Array {
  const n = Math.floor(rgba.length / 4);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!) / 255;
  const sorted = Float32Array.from(out).sort();
  const lo = sorted[Math.floor(n * 0.04)] ?? 0;
  const hi = sorted[Math.min(n - 1, Math.floor(n * 0.96))] ?? 1;
  const span = hi - lo;
  // A photo of one flat colour has nothing to stretch.
  if (span < 0.04) return out;
  for (let i = 0; i < n; i++) out[i] = Math.min(1, Math.max(0, (out[i]! - lo) / span));
  return out;
}

/**
 * Which places belong to the thing in a pack photo, and not to the plain background round it.
 * The background is the colour along the edges, followed inwards from the edges only, so a white label stays part of the pack.
 * Null when the picture has no plain background (a photo taken at home): then the whole picture is used.
 */
export function cutOut(rgba: ArrayLike<number>, cols: number, rows: number): boolean[] | null {
  const at = (x: number, y: number) => (y * cols + x) * 4;
  const edge: number[] = [];
  for (let x = 0; x < cols; x++) edge.push(at(x, 0), at(x, rows - 1));
  for (let y = 1; y < rows - 1; y++) edge.push(at(0, y), at(cols - 1, y));
  const mid = (k: number) => {
    const v = edge.map((i) => rgba[i + k]!).sort((a, b) => a - b);
    return v[v.length >> 1]!;
  };
  const bg = [mid(0), mid(1), mid(2)] as const;
  const far = (i: number) => Math.abs(rgba[i]! - bg[0]) + Math.abs(rgba[i + 1]! - bg[1]) + Math.abs(rgba[i + 2]! - bg[2]) > 54;
  if (edge.filter(far).length > edge.length * 0.34) return null;
  const inside = Array<boolean>(cols * rows).fill(true);
  const todo: [number, number][] = [];
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows || !inside[y * cols + x] || far(at(x, y))) return;
    inside[y * cols + x] = false;
    todo.push([x, y]);
  };
  for (let x = 0; x < cols; x++) (visit(x, 0), visit(x, rows - 1));
  for (let y = 0; y < rows; y++) (visit(0, y), visit(cols - 1, y));
  while (todo.length) {
    const [x, y] = todo.pop()!;
    visit(x + 1, y);
    visit(x - 1, y);
    visit(x, y + 1);
    visit(x, y - 1);
  }
  const kept = inside.filter(Boolean).length;
  // Next to nothing, or nearly everything: the edges were not a background after all.
  return kept < cols * rows * 0.06 || kept > cols * rows * 0.97 ? null : inside;
}

/** Where a box of the photo lands on the grid (all 0..1, from the top left). */
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** True when a place of the grid is inside a spot. Food is round, so its corners are left out; a receipt line is a band. */
export function inSpot(s: Spot, x: number, y: number, round: boolean): boolean {
  const dx = (x - s.x - s.w / 2) / Math.max(0.02, s.w / 2);
  const dy = (y - s.y - s.h / 2) / Math.max(0.012, s.h / 2);
  return round ? dx * dx + dy * dy <= 1 : Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
}

/** The part of a box that a photo fills without being cut or stretched. */
export function fitInside(imgW: number, imgH: number, boxW: number, boxH: number): Spot {
  const k = Math.min(boxW / imgW, boxH / imgH);
  const w = (imgW * k) / boxW;
  const h = (imgH * k) / boxH;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** Shape of the box a photo is shown in: its own, but never a ribbon. */
export const boxRatio = (imgW: number, imgH: number) => Math.min(1.5, Math.max(0.62, imgW / imgH));

/** Photos on Google Drive only allow their pixels to be read from their direct address. */
export function readableUrl(url: string): string {
  const id = /drive\.google\.com\/(?:thumbnail|uc|open)\?(?:[^#]*&)?id=([\w-]+)/.exec(url)?.[1] ?? /drive\.google\.com\/file\/d\/([\w-]+)/.exec(url)?.[1];
  return id ? `https://lh3.googleusercontent.com/d/${id}=w400` : url;
}
