// Six-month stacked bar chart for the Money tab. Memoised so page re-renders that don't change
// its data (opening a sheet, toggling "Show all") skip the Recharts work.
import { memo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatRM } from '@/lib/food/money';
import { formatAxisPrice } from '@/lib/price';

export interface StackCat {
  key: string;
  label: string;
  color: string;
}
export interface SpendStack {
  cats: StackCat[];
  rows: Record<string, string | number | undefined>[];
}

const tooltipProps = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)' },
  itemStyle: { color: 'var(--ink)' },
  labelStyle: { color: 'var(--ink-2)', fontWeight: 600 },
};
const margin = { top: 4, right: 0, bottom: 0, left: -18 };
const tick = { fontSize: 11, fill: 'var(--ink-3)' };
const cursor = { fill: 'var(--muted)' };
const axisFmt = (v: unknown) => formatAxisPrice(Number(v));
const valueFmt = (v: unknown, name: unknown): [string, string] => [formatRM(Math.round(Number(v) * 100)), String(name)];
const labelFmt = (label: unknown, payload: readonly { payload?: unknown }[] | undefined) => {
  const t = Number((payload?.[0]?.payload as { total?: number } | undefined)?.total) || 0;
  return `${String(label)} · ${formatRM(Math.round(t * 100))}`;
};
const sorter = (item: { value?: unknown }) => -(Number(item.value) || 0);

export const SpendChart = memo(function SpendChart({ stack, selected, onSelect }: { stack: SpendStack; selected: string; onSelect: (month: string) => void }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={stack.rows}
        margin={margin}
        onClick={(s) => {
          // Tapping anywhere in a month's column just selects that month.
          const idx = Number((s as unknown as { activeTooltipIndex?: number | string | null } | null)?.activeTooltipIndex);
          const key = Number.isInteger(idx) ? stack.rows[idx]?.key : undefined;
          if (typeof key === 'string' && key) onSelect(key);
        }}
        className="cursor-pointer"
      >
        <CartesianGrid stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} />
        <YAxis tickLine={false} axisLine={false} tick={tick} width={48} tickFormatter={axisFmt} />
        <Tooltip cursor={cursor} formatter={valueFmt} labelFormatter={labelFmt} itemSorter={sorter} {...tooltipProps} />
        {stack.cats.map((c, ci) => (
          <Bar key={c.key} dataKey={c.key} name={c.label} stackId="m" fill={c.color} isAnimationActive={false} radius={ci === stack.cats.length - 1 ? [5, 5, 0, 0] : 0}>
            {stack.rows.map((m) => (
              <Cell key={String(m.key)} fillOpacity={m.key === selected ? 1 : 0.4} />
            ))}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
});
