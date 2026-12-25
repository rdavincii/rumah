// Six months of spending. Slide across the months to read them, let go on one to open it.
// A category or shop picked in the list below lights up its share of every month.
import { CountFigure } from '@/components/Dots';
import { Bars, Readout, useScrub } from '@/components/Chart';
import { Card } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import { monthLabel } from '@/lib/dates';
import { formatAxisPrice } from '@/lib/price';

export interface SpendMonth {
  key: string;
  sen: number;
  /** What the picked category or shop took of it. */
  partSen: number;
}

export function SpendChart({ months, selected, onSelect, focus, note }: { months: SpendMonth[]; selected: string; onSelect: (month: string) => void; focus: string | null; /** Said about the open month. */ note: string }) {
  const scrub = useScrub(months.length, (i) => onSelect(months[i]!.key));
  const cur = Math.max(0, months.findIndex((m) => m.key === selected));
  const at = scrub.at ?? cur;
  const m = months[at]!;
  const avg = months.slice(0, -1).filter((x) => x.sen > 0);
  const avgSen = avg.length ? avg.reduce((s, x) => s + x.sen, 0) / avg.length : 0;
  const name = (k: string) => monthLabel(k, true);
  return (
    <Card className="p-4">
      <Readout
        figure={<CountFigure value={focus ? m.partSen : m.sen} format={(v) => formatRM(Math.round(v))} />}
        note={
          focus
            ? `on ${focus} in ${name(m.key)}, of ${formatRM(m.sen)}`
            : at === cur
              ? `spent in ${name(m.key)}${note}`
              : `spent in ${name(m.key)}`
        }
      />
      <Bars
        label="Spending by month"
        cols={months.map((x) => ({
          label: monthLabel(x.key),
          spoken: `${name(x.key)}: ${formatRM(x.sen)}${focus ? `, ${formatRM(x.partSen)} on ${focus}` : ''}`,
          value: x.sen / 100,
          parts: focus
            ? [
                { color: 'var(--hot)', value: x.partSen / 100 },
                { color: 'var(--lit-2)', value: (x.sen - x.partSen) / 100 },
              ]
            : undefined,
        }))}
        scrub={scrub}
        mark={cur}
        goal={avgSen > 0 && !focus ? avgSen / 100 : undefined}
        goalText="Average"
        tickText={(v) => formatAxisPrice(v)}
        axis={44}
      />
    </Card>
  );
}
