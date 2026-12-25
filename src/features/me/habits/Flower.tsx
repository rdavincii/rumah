// A habit's plant, drawn in dots for its growth stage: seed, sprout, seedling, bud, bloom, full bloom.
import { useMemo } from 'react';
import { dotPath, type Cell } from '@/lib/dots';
import type { Species } from '@/lib/me/garden';

const FULL: Record<'round' | 'star' | 'daisy', readonly string[]> = {
  round: ['...ppp', '..ppppp', '.pppcppp', '.ppcccpp', '.pppcppp', '..ppppp', '...ppp'],
  star: ['....p', '.p.ppp.p', '..ppppp', '.pppcppp', '..ppppp', '.p.ppp.p', '....p'],
  daisy: ['...p.p', '.p.ppp.p', '..pcccp', '.ppcccpp', '..pcccp', '.p.ppp.p', '...p.p'],
};
const LEAVES = ['.ll.s.ll', '..llsll', '...lsl', '....s', '....s'];
/** 9 dots wide. Rows are counted up from the pot. */
const STAGE: ((s: Species) => readonly string[])[] = [
  () => ['....d'],
  () => ['..l...l', '...lsl', '....s'],
  () => ['....l', '...lsl', '....s', ...LEAVES],
  () => ['....p', '...ppp', '...ppp', '....s', ...LEAVES],
  () => ['...ppp', '..ppppp', '..ppcpp', '..ppppp', '...ppp', '....s', ...LEAVES],
  (s) => [...FULL[s.petals <= 6 ? 'round' : s.petals <= 8 ? 'star' : 'daisy'], ...LEAVES],
];
const POT = ['.ooooooo', '..ooooo', '..ooooo'];
const ROWS = 15;

const BY_COLOR: Record<string, string> = { l: 'var(--leaf)', s: 'var(--leaf)', d: 'var(--hot)', o: 'var(--lit-2)' };

/** `resting`: not done yet today. The plant stands in plain dots and gets its colour when the habit is ticked. */
export function Flower({ stage, species, resting }: { stage: number; species: Species; resting?: boolean }) {
  const paths = useMemo(() => {
    const plant = [...STAGE[stage]!(species), ...POT];
    const by = new Map<string, Cell[]>();
    plant.forEach((row, i) => [...row].forEach((c, x) => c !== '.' && by.set(c, [...(by.get(c) ?? []), [x, ROWS - plant.length + i]])));
    return [...by].map(([c, cells]) => ({ c, d: dotPath(cells) }));
  }, [stage, species]);
  return (
    <svg viewBox={`0 0 9 ${ROWS}`} className="block h-auto w-full" fill="none" strokeWidth={0.74} strokeLinecap="round" aria-hidden="true">
      {paths.map(({ c, d }) => (
        <path
          key={c}
          d={d}
          style={{
            stroke: c === 'o' ? BY_COLOR.o : resting ? (c === 'c' ? 'var(--lit-2)' : 'var(--lit)') : c === 'p' ? species.petal : c === 'c' ? species.center : BY_COLOR[c],
            transition: 'stroke var(--duration-base) var(--ease-out)',
          }}
        />
      ))}
    </svg>
  );
}
