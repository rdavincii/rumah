import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import { AccountingRM, titleCaseWords } from './rows';

export interface Part {
  key: string;
  label: string;
  sen: number;
  color: string;
}

/** Donut with the month total in the middle and a tappable legend below. */
export function BreakdownDonut({
  parts,
  total,
  caption,
  onPick,
  embedded,
}: {
  parts: Part[];
  total: number;
  caption: string;
  onPick: (p: Part) => void;
  embedded?: boolean;
}) {
  const inner = (
    <>
      <div className="relative mx-auto h-48 w-full max-w-[240px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={parts}
              dataKey="sen"
              nameKey="label"
              innerRadius="62%"
              outerRadius="100%"
              paddingAngle={parts.length > 1 ? 1.5 : 0}
              stroke="none"
              isAnimationActive={false}
              onClick={(d) => {
                const key = (d as unknown as { payload?: { key?: string } }).payload?.key ?? (d as unknown as { key?: string }).key;
                const p = parts.find((x) => x.key === key);
                if (p) onPick(p);
              }}
              className="cursor-pointer outline-none"
            >
              {parts.map((p) => (
                <Cell key={p.key} fill={p.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xs text-ink-3">{caption}</span>
          <span className="font-rounded text-[20px] font-semibold tracking-tight tabular-nums">{formatRM(total)}</span>
        </div>
      </div>
      <ul className="mt-3 -mx-2">
        {parts.map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => onPick(p)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm active:bg-muted">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{titleCaseWords(p.label)}</span>
              <span className="shrink-0 text-ink-3 tabular-nums">{total > 0 ? Math.round((p.sen / total) * 100) : 0}%</span>
              <AccountingRM sen={p.sen} />
              <ChevronRight size={15} className="shrink-0 text-ink-3" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
  if (embedded) return <div className="mt-3">{inner}</div>;
  return <Card className="p-4">{inner}</Card>;
}
