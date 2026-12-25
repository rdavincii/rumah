// Calorie trend (7 / 30 days) and weight log with chart.
import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { commit } from '@/app/state';
import { Bars, LineGraph, Readout, useScrub } from '@/components/Chart';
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

const shortDay = (key: string) => {
  const [, m, d] = key.split('-').map(Number);
  return `${d}/${m}`;
};

const dayName = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
};

export function CalorieTrend({ meals, todayKey, target }: { meals: MealLike[]; todayKey: string; target: number }) {
  const [n, setN] = useState<'7' | '30'>('7');
  const en = useEnergy();
  const data = useMemo(
    () => calorieTrend(meals, todayKey, TZ, Number(n)).map((d) => ({ ...d, kcal: d.kcal == null ? d.kcal : en.n(d.kcal) })),
    [meals, todayKey, n, en],
  );
  const scrub = useScrub(data.length);
  const avg = averageIntake(data);
  const goal = en.n(target);
  const at = scrub.at == null ? null : data[scrub.at]!;
  const say = (v: number) => `${v.toLocaleString('en-MY')} ${en.unit}`;
  const note = (v: number) => (goal > 0 ? (v > goal ? `${say(v - goal)} over the target` : `${say(goal - v)} under the target`) : 'eaten');
  return (
    <Card className="p-4">
      <Readout
        figure={at ? (at.kcal == null ? 'Nothing logged' : say(at.kcal)) : avg ? say(avg.avg) : 'No days yet'}
        note={at ? `${dayName(at.day)}${at.kcal != null ? `, ${note(at.kcal)}` : ''}` : avg ? `a day on average, over ${avg.days} logged day${avg.days > 1 ? 's' : ''}` : 'Log a meal and this fills in'}
        aside={
          <div className="w-32 shrink-0">
            <Segmented aria-label="Calorie trend period" value={n} onChange={setN} options={[{ value: '7', label: '7 d' }, { value: '30', label: '30 d' }]} />
          </div>
        }
      />
      <Bars
        label="Calories by day"
        cols={data.map((d) => ({ label: n === '7' ? dayName(d.day).slice(0, 3) : shortDay(d.day), value: d.kcal ?? null, spoken: `${dayName(d.day)}: ${d.kcal == null ? 'nothing logged' : say(d.kcal)}` }))}
        scrub={scrub}
        goal={goal}
        goalText="Target"
        mark={data.length - 1}
        tickText={(v) => v.toLocaleString('en-MY')}
      />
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
  const data = weights.slice(-60).map((w) => ({ day: dayKey(w.ts, TZ), kg: shown(w.weightKg) }));
  const scrub = useScrub(data.length);
  const at = scrub.at == null ? null : data[scrub.at]!;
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
      <Readout
        figure={at ? `${at.kg} ${wu}` : latest ? formatBodyWeight(latest.weightKg, system) : 'Not weighed yet'}
        note={
          at
            ? dayName(at.day)
            : [
                change != null && `${change > 0 ? '+' : ''}${change} ${wu} since ${formatDate(dayKey(first!.ts, TZ), true)}`,
                profile?.targetWeightKg && `goal ${formatBodyWeight(profile.targetWeightKg, system)}${profile.targetWeightDate ? ` by ${formatDate(profile.targetWeightDate, true)}` : ''}`,
              ]
                .filter(Boolean)
                .join(', ') || 'Save a weight to start the line'
        }
      />
      {data.length > 1 && (
        <LineGraph
          label="Weight"
          points={data.map((d) => ({ label: shortDay(d.day), value: d.kg, spoken: `${dayName(d.day)}: ${d.kg} ${wu}` }))}
          scrub={scrub}
          goal={profile?.targetWeightKg ? shown(profile.targetWeightKg) : undefined}
          goalText="Goal"
        />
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
          className="min-w-0 flex-1"
        />
        <Button type="submit" variant="primary" className="h-11" disabled={!kg}>Save</Button>
      </form>
      {rows.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {(showAll ? rows : rows.slice(0, 3)).map((w) => (
            <li key={w.id} className="flex items-center gap-2 py-2 text-[15px]">
              <span className="min-w-0 flex-1 text-ink-2">{formatDate(dayKey(w.ts, TZ), true)}</span>
              <span className="shrink-0 whitespace-nowrap font-medium">{formatBodyWeight(w.weightKg, system)}</span>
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
