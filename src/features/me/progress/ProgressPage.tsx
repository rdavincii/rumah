import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { Bars, LineGraph, Readout, useScrub } from '@/components/Chart';
import { CountFigure } from '@/components/Dots';
import { ProgressBar } from '@/components/ui';
import { Card, EmptyState, Section } from '@/features/me/ui/Card';
import { Segmented } from '@/features/me/ui/Field';
import { Icon } from '@/features/me/ui/Icon';
import { moodLabel } from '@/features/me/ui/Mood';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useRows, useSettings } from '@/lib/me/data';
import { addDays, formatDate, monthName, parts, rangeDays, startOfWeek, startOfMonth, type LocalDate } from '@/lib/me/dates';
import { habitTotals, type Period } from '@/lib/me/totals';
import { addStats, entryStreak, rangeStats, streaks, type RangeStats } from '@/lib/me/streaks';
import { ACHIEVEMENTS, levelProgress, levelTitle } from '@/lib/me/xp';
import { useWide } from '@/lib/useMedia';
import { useHabitData } from '@/features/me/habits/habitData';
import { useGratitude, useJournal, useCheckins } from '@/features/me/journal/journalData';
import { DayGrid, type DaySquare } from './DayGrid';

const pct = (r: number | null) => (r === null ? 'Not due' : `${Math.round(r * 100)}%`);
/** A habit is not judged on fewer due days than this. */
const MIN_OPPORTUNITIES = 5;
const dayMonth = (d: LocalDate) => `${parts(d).d} ${monthName(parts(d).m)}`;

export default function ProgressPage() {
  const { today, weekStart, dateFormat, gamification } = useSettings();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [period, setPeriod] = useState<Period>('week');
  const wide = useWide();
  const data = useHabitData();
  const comps = useRows('habit_completions');
  const plans = useRows('plans');
  const xpRows = useRows('xp_events');
  const earned = useRows('achievements');
  const { dates: gDates } = useGratitude();
  const { entries: journal } = useJournal();
  const { all: checkins } = useCheckins();

  const from = addDays(today, -(days - 1));
  const range = useMemo(() => rangeDays(from, today), [from, today]);

  const perHabit = useMemo(() => data.active.map(h => {
    const map = data.mapFor(h.id);
    return { habit: h, stats: rangeStats(h, map, from, today, today, weekStart), streak: streaks(h, map, today, weekStart) };
  }), [data, from, today, weekStart]);
  const overall: RangeStats = perHabit.reduce<RangeStats>((a, p) => addStats(a, p.stats), { scheduled: 0, done: 0, skipped: 0, rate: null });
  const ranked = perHabit.filter(p => p.stats.scheduled >= MIN_OPPORTUNITIES && p.stats.rate !== null).sort((a, b) => b.stats.rate! - a.stats.rate!);
  const attention = [...ranked].reverse().filter(p => p.stats.rate! < 0.7).slice(0, 3);

  // heatmap: last 12 weeks, share of scheduled habits completed per day
  const heat = useMemo(() => {
    const start = startOfWeek(addDays(today, -83), weekStart);
    const doneBy = new Map<LocalDate, number>();
    for (const c of comps) if (c.status === 'done') doneBy.set(c.local_date, (doneBy.get(c.local_date) ?? 0) + 1);
    const weeks: DaySquare[][] = [];
    for (let w = start; w <= today; w = addDays(w, 7)) {
      weeks.push(Array.from({ length: 7 }, (_, i) => {
        const date = addDays(w, i);
        if (date > today) return { date, n: null, share: 0 };
        const n = doneBy.get(date) ?? 0;
        const sched = data.active.filter(h => {
          if (h.frequency_type === 'weekly_target' || h.start_date > date) return false;
          const st = rangeStats(h, data.mapFor(h.id), date, date, today, weekStart);
          return st.scheduled + st.skipped > 0;
        }).length;
        return { date, n, share: n === 0 ? 0 : n / Math.max(sched, n) };
      }));
    }
    return weeks;
  }, [comps, data, today, weekStart]);

  // total habits completed per week / month (independent of the range selector)
  const totals = useMemo(() => habitTotals(comps.filter(c => c.status === 'done').map(c => c.local_date), period, today, weekStart, 12), [comps, period, today, weekStart]);
  const totalDone = totals.reduce((s, b) => s + b.count, 0);
  const bestBucket = totals.reduce((m, b) => (b.count > m.count ? b : m), totals[0]!);
  const unitWord = period === 'week' ? 'week' : 'month';

  // gratitude / journal frequency in range
  const gDays = range.filter(d => gDates.has(d)).length;
  const jDates = useMemo(() => new Set(journal.map(e => e.local_date)), [journal]);
  const jDays = range.filter(d => jDates.has(d)).length;
  const gStreak = entryStreak(gDates, today);

  // planned vs completed, by week (last 8)
  const planWeeks = useMemo(() => {
    const thisWeek = startOfWeek(today, weekStart);
    return Array.from({ length: 8 }, (_, i) => {
      const w = addDays(thisWeek, -7 * (7 - i)), e = addDays(w, 6);
      const inW = plans.filter(p => !p.deleted_at && p.plan_date >= w && p.plan_date <= e && p.plan_date <= today);
      return { label: dayMonth(w), planned: inW.length, completed: inW.filter(p => p.status === 'done').length };
    });
  }, [plans, today, weekStart]);
  const planTotal = planWeeks.reduce((s, w) => s + w.planned, 0);

  // mood trend (evening mood preferred, otherwise morning)
  const mood = useMemo(() => range.map(d => {
    const c = checkins.find(x => x.local_date === d);
    const v = c ? (c.evening_mood ?? c.morning_mood) : null;
    return { date: d, label: dayMonth(d), mood: v };
  }), [range, checkins]);
  const moodPoints = mood.filter(m => m.mood !== null).length;

  // monthly records
  const monthly = useMemo(() => {
    const by = new Map<string, Set<LocalDate>>();
    for (const c of comps) if (c.status === 'done') { const k = startOfMonth(c.local_date); (by.get(k) ?? by.set(k, new Set()).get(k)!).add(c.local_date); }
    const list = [...by.entries()].map(([k, s]) => ({ month: k, active: s.size })).sort((a, b) => b.active - a.active);
    return { thisMonth: by.get(startOfMonth(today))?.size ?? 0, best: list[0] ?? null };
  }, [comps, today]);

  const xp = xpRows.reduce((s, e) => s + e.xp, 0);
  const lp = levelProgress(xp);
  const longest = perHabit.reduce<(typeof perHabit)[number] | null>((a, p) => (a && a.streak.best >= p.streak.best ? a : p), null);

  const doneScrub = useScrub(totals.length);
  const planScrub = useScrub(planWeeks.length);
  const moodScrub = useScrub(mood.length);
  const thisUnit = period === 'week' ? 'this week' : 'this month';

  const hasAny = comps.length > 0 || plans.length > 0 || gDates.size > 0 || journal.length > 0 || checkins.length > 0;
  if (!hasAny) {
    return (
      <div>
        <MeHeader title="Progress" />
        <Card><EmptyState icon={<BarChart3 size={24} strokeWidth={1.75} />} title="Nothing to show yet">Tick a habit, write a gratitude line or finish a to-do, and it shows up here.</EmptyState></Card>
      </div>
    );
  }

  const d = doneScrub.at != null ? totals[doneScrub.at]! : null;
  const w = planScrub.at != null ? planWeeks[planScrub.at]! : null;
  const m = moodScrub.at != null ? mood[moodScrub.at]! : null;
  const planDone = planWeeks.reduce((sum, x) => sum + x.completed, 0);
  const activeDays = heat.flat().filter(x => x.n).length;

  const left = (
    <>
      <Section title="Habits kept">
        <Card className="overflow-hidden">
          <div className="p-4">
            <p className="mb-2"><CountFigure value={Math.round((overall.rate ?? 0) * 100)} format={v => `${Math.round(v)}%`} size="xl" /></p>
            <p className="text-[13px] text-ink-3">
              {overall.scheduled > 0
                ? `${overall.done} of ${overall.scheduled} done${overall.skipped ? `, ${overall.skipped} skipped` : ''}. Skipped days are not counted against you.`
                : 'No habits have been due in this period yet.'}
            </p>
          </div>
          {perHabit.length > 0 && (
            <ul className="border-t border-sep">
              {[...perHabit].sort((a, b) => (b.stats.rate ?? -1) - (a.stats.rate ?? -1)).map(p => (
                <li key={p.habit.id} className="border-sep not-first:border-t">
                  <Link to={`/me/habits/${p.habit.id}`} className="press-dim flex items-center gap-3 px-4 py-3">
                    <Icon name={p.habit.icon} size={20} className="shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate text-[15px] font-medium">{p.habit.name}</span>
                        <span className="shrink-0 text-[15px] font-medium">{pct(p.stats.rate)}</span>
                      </span>
                      <span className="mt-1.5 flex items-center gap-3">
                        <span className="min-w-0 flex-1"><ProgressBar value={p.stats.rate ?? 0} tone="plain" dots={28} /></span>
                        <span className="shrink-0 text-xs text-ink-3">{p.streak.current > 0 ? `${p.streak.current} ${p.streak.unit === 'weeks' ? 'wk' : p.streak.current === 1 ? 'day' : 'days'} in a row` : 'No streak'}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {attention.length > 0 && <p className="text-[13px] text-ink-3">Could use some care: {attention.map(p => p.habit.name).join(', ')}.</p>}
        {ranked.length === 0 && perHabit.length > 0 && <p className="text-[13px] text-ink-3">Rumah points out a habit that needs care once it has been due {MIN_OPPORTUNITIES} times.</p>}
      </Section>

      <Section title="Last 12 weeks">
        <Card className="p-4">
          <DayGrid weeks={heat} say={x => formatDate(x, dateFormat, { year: true })} figure={`${activeDays} days`} note="with a habit done. Gold days are the ones where everything due was done." />
        </Card>
      </Section>
    </>
  );

  const right = (
    <>
      <Section title="Habits done">
        <Segmented label="Group by" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
        <Card className="p-4">
          <Readout
            figure={d ? d.count : totalDone}
            note={
              d
                ? doneScrub.at === totals.length - 1 ? `done ${thisUnit} so far` : `done in ${period === 'week' ? `the week of ${d.label}` : d.label}`
                : totalDone === 0 ? `Nothing done in the last 12 ${unitWord}s yet` : `in 12 ${unitWord}s, best was ${bestBucket.label} with ${bestBucket.count}`
            }
          />
          <Bars
            label={`Habits done per ${unitWord}`}
            cols={totals.map(b => ({ label: b.label, value: b.count, spoken: `${b.label}: ${b.count} done` }))}
            scrub={doneScrub}
            mark={totals.length - 1}
            room={period === 'week' ? 4 : 6}
            axis={32}
          />
        </Card>
      </Section>

      <Section title="Mood">
        {moodPoints < 2 ? <Card><p className="p-4 text-[15px] text-ink-2">Pick a mood in a few check-ins and a line appears here. It is a personal note, not a medical measure.</p></Card> : (
          <Card className="p-4">
            <Readout
              figure={m ? (m.mood ? moodLabel(m.mood) : 'No check-in') : moodLabel(Math.round(mood.reduce((sum, x) => sum + (x.mood ?? 0), 0) / moodPoints))}
              note={m ? `on ${formatDate(m.date, dateFormat)}` : `on average, over ${moodPoints} check-ins`}
            />
            <LineGraph
              label="Mood by day"
              points={mood.map(x => ({ label: x.label, value: x.mood, spoken: `${x.label}: ${x.mood ? moodLabel(x.mood) : 'no check-in'}` }))}
              scrub={moodScrub}
              domain={[1, 5]}
              ticks={[1, 3, 5]}
              tickText={v => moodLabel(v)}
              axis={48}
              height={116}
            />
          </Card>
        )}
      </Section>

      <Section title="To-dos">
        {planTotal === 0 ? <Card><p className="p-4 text-[15px] text-ink-2">No to-dos with dates in the last 8 weeks.</p></Card> : (
          <Card className="p-4">
            <Readout figure={w ? `${w.completed} of ${w.planned}` : `${planDone} of ${planTotal}`} note={w ? `done in the week of ${w.label}` : 'done in 8 weeks. The pale bar is what was planned.'} />
            <Bars
              label="To-dos per week"
              cols={planWeeks.map(x => ({ label: x.label, value: x.completed, behind: x.planned, spoken: `Week of ${x.label}: ${x.completed} of ${x.planned} done` }))}
              scrub={planScrub}
              mark={planWeeks.length - 1}
              room={4}
              axis={32}
              height={116}
            />
          </Card>
        )}
      </Section>

      <Section title="Records">
        <Card>
          <dl className="divide-y divide-line px-4 text-[15px] [&>div]:flex [&>div]:min-h-12 [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&_dd]:text-right [&_dd]:font-medium [&_dt]:text-ink-2">
            <div><dt>Days with gratitude</dt><dd>{gDays} of {days}{gStreak.current > 1 ? `, ${gStreak.current} in a row` : ''}</dd></div>
            <div><dt>Days with a journal entry</dt><dd>{jDays} of {days}</dd></div>
            <div><dt>Active days this month</dt><dd>{monthly.thisMonth}</dd></div>
            {monthly.best && <div><dt>Best month</dt><dd>{monthName(parts(monthly.best.month).m, true)} {parts(monthly.best.month).y}, {monthly.best.active} days</dd></div>}
            {longest && longest.streak.best > 0 && <div><dt>Longest streak</dt><dd>{longest.streak.best} {longest.streak.unit === 'weeks' ? 'weeks' : 'days'}, {longest.habit.name}</dd></div>}
            {gamification && <div><dt>Level</dt><dd>{lp.level}, {levelTitle(lp.level)}</dd></div>}
          </dl>
          {gamification && (
            <Link to="/me/badges" className="press-dim flex min-h-12 items-center border-t border-sep px-4 text-[15px] font-medium text-accent">
              Badges, {earned.length} of {ACHIEVEMENTS.length}
            </Link>
          )}
        </Card>
      </Section>
    </>
  );

  return (
    <div>
      <MeHeader title="Progress" />
      <Segmented label="Time range" value={days} onChange={setDays} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} className="mb-6 lg:max-w-md" />
      {wide ? (
        <div className="grid grid-cols-2 gap-x-14">
          <div className="min-w-0 space-y-9">{left}</div>
          <div className="min-w-0 space-y-9">{right}</div>
        </div>
      ) : (
        <div className="space-y-9">{left}{right}</div>
      )}
    </div>
  );
}
