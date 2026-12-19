// Calorie trend (7 / 30 days) and weight log with chart.
import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { commit } from '@/app/state';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, Card, Input, Segmented } from '@/components/ui';
import { cleanDecimalTyping, decimalInputProps, parseDecimal } from '@/lib/decimal';
import { formatDate } from '@/lib/dates';
import { useEnergy } from '@/lib/food/energy';
import { averageIntake, calorieTrend, type MealLike } from '@/lib/food/stats';
import { dayKey } from '@/lib/food/time';
import type { FoodProfile, WeightRow } from '@/lib/food/types';
import { newId } from '@/lib/ops';
import { bodyWeightLabel, formatBodyWeight, kgTo, toKg, useUnitPrefs } from '@/lib/units';
import { TZ } from './useFood';

export const tooltipProps = {
  contentStyle: { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, fontSize: 12, color: 'var(--ink)' },
  itemStyle: { color: 'var(--ink)' },
  labelStyle: { color: 'var(--ink-2)', fontWeight: 600 },
};
const tick = { fontSize: 11, fill: 'var(--ink-3)' };
const shortDay = (key: string) => {
  const [, m, d] = key.split('-').map(Number);
  return `${d}/${m}`;
};

export function CalorieTrend({ meals, todayKey, target }: { meals: MealLike[]; todayKey: string; target: number }) {
  const [n, setN] = useState<'7' | '30'>('7');
  const en = useEnergy();
  const data = useMemo(
    () => calorieTrend(meals, todayKey, TZ, Number(n)).map((d) => ({ ...d, kcal: d.kcal == null ? d.kcal : en.n(d.kcal), label: shortDay(d.day) })),
    [meals, todayKey, n, en],
  );
  const avg = averageIntake(data);
  const goal = en.n(target);
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-[15px] text-ink-3">Daily average</p>
          <p className="text-xl font-semibold tabular-nums">{avg ? `${avg.avg.toLocaleString('en-MY')} ${en.unit}` : '–'}</p>
          {avg && <p className="text-[13px] text-ink-3 tabular-nums">over {avg.days} logged day{avg.days > 1 ? 's' : ''}</p>}
        </div>
        <div className="w-36">
          <Segmented aria-label="Calorie trend period" value={n} onChange={setN} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
        </div>
      </div>
      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} interval={n === '7' ? 0 : 6} />
            <YAxis tickLine={false} axisLine={false} tick={tick} width={44} domain={[0, (max: number) => Math.ceil(Math.max(max, goal) * 1.05)]} />
            <Tooltip cursor={{ fill: 'var(--muted)' }} formatter={(v) => [v == null ? 'Not logged' : `${v} ${en.unit}`, 'Eaten']} {...tooltipProps} />
            <ReferenceLine y={goal} stroke="var(--warn)" strokeDasharray="4 4" />
            <Bar dataKey="kcal" fill="var(--accent)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-center text-[13px] text-ink-3">Dashed line: your target ({en.fmt(target)})</p>
    </Card>
  );
}

export function WeightCard({ weights, memberId, profile }: { weights: WeightRow[]; memberId: string; profile?: FoodProfile }) {
  const [{ system }] = useUnitPrefs();
  const wu = bodyWeightLabel(system);
  const shown = (k: number) => kgTo(k, system);
  const [kgText, setKgText] = useState('');
  const typed = parseDecimal(kgText) ?? undefined;
  const kg = typed == null ? undefined : toKg(typed, system);
  const [showAll, setShowAll] = useState(false);
  const latest = weights[weights.length - 1];
  const data = weights.slice(-60).map((w) => ({ label: shortDay(dayKey(w.ts, TZ)), kg: shown(w.weightKg) }));
  const first = weights[0];
  const change = latest && first && latest !== first ? Math.round((shown(latest.weightKg) - shown(first.weightKg)) * 10) / 10 : null;

  function save() {
    if (!kg || kg < 20 || kg > 400) return toast(system === 'imperial' ? 'Enter a weight between 44 and 880 lb' : 'Enter a weight between 20 and 400 kg');
    const w = Math.round(kg * 10) / 10;
    commit([
      { t: 'upsert', table: 'weights', row: { id: newId(), memberId, ts: Date.now(), weightKg: w } },
      { t: 'upsert', table: 'foodProfiles', row: { id: memberId, currentWeightKg: w } },
    ]);
    setKgText('');
    toast(`Weight saved: ${formatBodyWeight(w, system)}`);
  }

  const rows = [...weights].reverse();
  return (
    <Card className="p-4">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-[15px] text-ink-3">Latest</p>
          <p className="text-xl font-semibold tabular-nums">{latest ? formatBodyWeight(latest.weightKg, system) : '–'}</p>
        </div>
        <div className="text-right text-[13px] text-ink-3 tabular-nums">
          {change != null && <p>{change > 0 ? '+' : ''}{change} {wu} since {formatDate(dayKey(first!.ts, TZ), true)}</p>}
          {profile?.targetWeightKg && <p>Goal {formatBodyWeight(profile.targetWeightKg, system)}{profile.targetWeightDate ? ` by ${formatDate(profile.targetWeightDate, true)}` : ''}</p>}
        </div>
      </div>
      {data.length > 1 && (
        <div className="mt-3 h-36">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={tick} minTickGap={24} />
              <YAxis tickLine={false} axisLine={false} tick={tick} width={44} domain={['dataMin - 1', 'dataMax + 1']} />
              <Tooltip formatter={(v) => [`${v} ${wu}`, 'Weight']} {...tooltipProps} />
              {profile?.targetWeightKg && <ReferenceLine y={shown(profile.targetWeightKg)} stroke="var(--warn)" strokeDasharray="4 4" />}
              <Line dataKey="kg" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Input
          {...decimalInputProps}
          name="weight"
          value={kgText}
          onChange={(e) => setKgText(cleanDecimalTyping(e.target.value))}
          placeholder={`Today’s weight (${wu})`}
          aria-label={`Today’s weight in ${wu}`}
          className="min-w-0 flex-1 tabular-nums"
        />
        <Button type="submit" variant="primary" className="h-11" disabled={!kg}>Save</Button>
      </form>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {(showAll ? rows : rows.slice(0, 3)).map((w) => (
            <li key={w.id} className="flex items-center gap-2 py-2 text-[15px]">
              <span className="min-w-0 flex-1 text-ink-2">{formatDate(dayKey(w.ts, TZ), true)}</span>
              <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{formatBodyWeight(w.weightKg, system)}</span>
              <button
                type="button"
                aria-label={`Delete weight ${formatBodyWeight(w.weightKg, system)} on ${formatDate(dayKey(w.ts, TZ), true)}`}
                className="hit-44 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-muted"
                onClick={() => commitWithUndo([{ t: 'delete', table: 'weights', id: w.id }], 'Weight deleted')}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 3 && (
        <Button variant="ghost" size="sm" className="mt-1 w-full" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all (${rows.length})`}
        </Button>
      )}
    </Card>
  );
}
