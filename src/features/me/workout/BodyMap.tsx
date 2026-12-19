import type { ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';
import type { MuscleReport } from '@/lib/me/workout/analysis';
import type { MuscleId } from '@/lib/me/workout/catalog';
import { BACK_VIEW, FRONT_VIEW, type BodyView } from './bodyShapes';

export type MapMode = 'volume' | 'recovery';

/** Neutral body grey, readable on the card in light and dark. */
const BODY = 'color-mix(in srgb, var(--c-ink-muted) 30%, var(--c-surface))';
const mix = (token: string, pct: number) => `color-mix(in srgb, var(${token}) ${pct}%, ${BODY})`;

/** Colour is only a hint: every muscle also has a text label and status in the list under the map. */
export function muscleFill(r: MuscleReport | undefined, mode: MapMode): string {
  if (!r) return BODY;
  if (mode === 'recovery') {
    if (r.daysSince === null) return BODY;
    return r.readyInDays > 0 ? mix('--c-warn', 75) : mix('--c-accent', 55);
  }
  switch (r.status) {
    case 'none': return BODY;
    case 'low': return mix('--c-warn', 60);
    case 'good': return mix('--c-accent', 65);
    case 'high': return 'var(--c-accent)';
  }
}

export const describeMuscle = (r: MuscleReport, mode: MapMode) =>
  mode === 'recovery'
    ? `${r.label}: ${r.daysSince === null ? 'not trained yet' : r.readyInDays > 0 ? `recovering, ready in ${r.readyInDays} day${r.readyInDays === 1 ? '' : 's'}` : 'ready'}`
    : `${r.label}: ${r.weekSets} sets this week, ${r.status === 'none' ? 'none yet' : r.status}`;

/** A tappable muscle: one focusable button for the whole muscle (both sides). */
function Region({ id, report, mode, selected, onSelect, fill, children }: {
  id: MuscleId; report: MuscleReport | undefined; mode: MapMode; selected: boolean; onSelect?: (id: MuscleId) => void; fill: string; children: ReactNode;
}) {
  // Presentation attributes (not inline style) so the focus-visible class below can override the stroke.
  const paint = { fill, stroke: selected ? 'var(--c-ink)' : 'none', strokeWidth: selected ? 1.1 : 0, strokeLinejoin: 'round' as const };
  // Without onSelect (the small single-muscle figures) the muscle is just a picture, not a button.
  if (!onSelect) return <g {...paint} aria-hidden="true">{children}</g>;
  return (
    <g
      {...paint}
      role="button" tabIndex={0} aria-pressed={selected} aria-label={report ? describeMuscle(report, mode) : id}
      className="cursor-pointer outline-none focus-visible:[stroke:var(--c-accent)] focus-visible:[stroke-width:1.6]"
      onClick={() => onSelect(id)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } }}
    >{children}</g>
  );
}

interface Props {
  reports: readonly MuscleReport[]; mode: MapMode; selected: MuscleId | null;
  onSelect?: (id: MuscleId) => void;
  /** Show only this muscle highlighted, ignoring the reports (used for a "what does this train?" picture). */
  only?: readonly MuscleId[];
  className?: string;
}

// Both boxes have the same 1:2 shape so the figures sit at the same height side by side.
const SIDES: readonly { name: 'Front' | 'Back'; view: BodyView; viewBox: string }[] = [
  { name: 'Front', view: FRONT_VIEW, viewBox: '0 0 100 200' },
  { name: 'Back', view: BACK_VIEW, viewBox: '-5.5 0 111 222' },
];

export function BodyMap({ reports, mode, selected, onSelect, only, className }: Props) {
  const by = new Map(reports.map(r => [r.id, r]));
  const fillFor = (id: MuscleId) => (only ? (only.includes(id) ? 'var(--c-accent)' : BODY) : muscleFill(by.get(id), mode));

  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:gap-6 mx-auto', className ?? 'max-w-md')}>
      {SIDES.map(({ name, view, viewBox }) => (
        <figure key={name} className="m-0">
          <svg viewBox={viewBox} className="w-full h-auto" role="group" aria-label={`${name} view of the body`}>
            <g fill={BODY} aria-hidden="true">{view.base.map((p, i) => <polygon key={i} points={p} />)}</g>
            {view.muscles.map(m => (
              <Region key={m.id} id={m.id} report={by.get(m.id)} mode={mode} selected={selected === m.id} onSelect={onSelect} fill={fillFor(m.id)}>
                {m.polys.map((p, i) => <polygon key={i} points={p} />)}
              </Region>
            ))}
          </svg>
          <figcaption className="text-center text-xs font-medium text-ink-2 mt-1">{name}</figcaption>
        </figure>
      ))}
    </div>
  );
}
