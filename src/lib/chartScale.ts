/** Round numbers for an axis: 0, 500, 1000 … covering the data. */
export function niceTicks(min: number, max: number, want = 3): number[] {
  if (!(max > min)) max = min + 1;
  const raw = (max - min) / want;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw - 1e-9)!;
  const from = Math.floor(min / step + 1e-9) * step;
  const out: number[] = [];
  for (let i = 0; i <= 12; i++) {
    const v = Number((from + i * step).toFixed(6));
    out.push(v);
    if (v >= max - 1e-9) break;
  }
  return out;
}

/** Which labels under the chart to write so they never touch: the last one always, then every nth back from it. */
export function labelEvery(n: number, room = 7): (i: number) => boolean {
  const step = Math.max(1, Math.ceil(n / room));
  return (i) => (n - 1 - i) % step === 0;
}

/** The column under a finger at `x` of a plot `width` wide. */
export function columnAt(x: number, width: number, n: number): number {
  if (n <= 0 || width <= 0) return 0;
  return Math.max(0, Math.min(n - 1, Math.floor((x / width) * n)));
}
