// Dot matrix: figures, gauges and spinners drawn as small round dots. Pure maths, no screen needed.

export type Cell = readonly [x: number, y: number];

/** 5 x 7 figures, one string per row, bottom row last. Narrow marks are 1 to 3 wide. */
const GLYPHS: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
  // Its tail hangs under the line, so 1,240 never reads as 1.240.
  ',': ['..', '..', '..', '..', '..', '..', '.#', '#.'],
  ':': ['.', '.', '#', '.', '.', '#', '.'],
  '-': ['...', '...', '...', '###', '...', '...', '...'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '×': ['.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '.....'],
  '÷': ['.....', '..#..', '.....', '#####', '.....', '..#..', '.....'],
};
GLYPHS['−'] = GLYPHS['-']!;
GLYPHS['*'] = GLYPHS['×']!;
GLYPHS['/'] = GLYPHS['÷']!;

/** Splits "RM 1,240.50" into words and figures. Only figures are drawn in dots. */
export function figureParts(text: string): { text: string; dots: boolean }[] {
  const out: { text: string; dots: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(/[+\-−]?\d(?:[\d,.:]*\d)?/g)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), dots: false });
    out.push({ text: m[0], dots: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), dots: false });
  return out;
}

/** The dots of one figure, and how many dots wide it is. */
export function glyphCells(figure: string): { cells: Cell[]; width: number } {
  const cells: Cell[] = [];
  let x = 0;
  for (const ch of figure) {
    const g = GLYPHS[ch];
    if (!g) continue;
    g.forEach((row, y) => [...row].forEach((c, i) => c === '#' && cells.push([x + i, y])));
    x += g[0]!.length + 1;
  }
  return { cells, width: Math.max(0, x - 1) };
}

/** How many of `n` dots are lit. A little is never drawn as nothing, and nearly full never as full. */
export function litCount(fill: number, n: number): number {
  if (!(fill > 0)) return 0;
  if (fill >= 1) return n;
  return Math.max(1, Math.min(n - 1, Math.round(fill * n)));
}

/** Every dot of a grid in the order they light: up from the floor, or along from the left. */
export function gridOrder(cols: number, rows: number, dir: 'up' | 'right' = 'up'): Cell[] {
  const out: Cell[] = [];
  if (dir === 'up') for (let y = rows - 1; y >= 0; y--) for (let x = 0; x < cols; x++) out.push([x, y]);
  else for (let x = 0; x < cols; x++) for (let y = rows - 1; y >= 0; y--) out.push([x, y]);
  return out;
}

/** One SVG path for many dots: zero-length strokes with round caps. The hair of length is for Safari. */
export const dotPath = (cells: readonly Cell[]): string => cells.map(([x, y]) => `M${x + 0.5} ${y + 0.5}h.001`).join('');

/** A share of a dotted column, rounded to whole rows so no dot is cut in half. */
export function snapRows(share: number, rows: number): number {
  return litCount(share, rows) / rows;
}

/** The dots of one braille character (2 wide, 4 high), read from its code point. */
export function brailleCells(ch: string): Cell[] {
  const bits = (ch.codePointAt(0) ?? 0x2800) - 0x2800;
  const at: Cell[] = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]];
  return at.filter((_, i) => bits & (1 << i));
}

/** The common braille spinner: a short worm of dots walking round its cell. */
export const SPINNER_FRAMES = [...'⣷⣯⣟⡿⢿⣻⣽⣾'];
