import { useState } from 'react';
import { Check, Droplets, Moon, Pencil, Sun } from 'lucide-react';
import { Button } from '@/features/me/ui/Button';
import { Card, Section } from '@/features/me/ui/Card';
import { Chip, Segmented } from '@/features/me/ui/Field';
import { cn } from '@/features/me/ui/cn';
import { addDays, startOfWeek, weekdayName, weekdayOf, type LocalDate } from '@/lib/me/dates';
import { toast } from '@/lib/me/toast';
import { ensureSkincareHabits, logSkincare, setSkincare, setSkincareRoutines } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { EXPERIENCES, SKINS, nextExperience, retinolNights, type Experience, type Skin } from '@/lib/me/skincare';
import { commit, useApp } from '@/app/state';
import { WEEKDAYS } from '@/lib/predict';
import { daysOf, defaultBathSteps, mainActive, stepsOn, type Period, type Routines } from '@/lib/me/skincareRoutine';
import { useSkincare } from './skincareData';
import { MyProducts } from './MyProducts';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { WeekStrip } from './WeekStrip';
import { RoutineEditor, stepSummary } from './RoutineEditor';
import { AskAiReview, RoutineTips } from './RoutineCheck';

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const GUIDE: { name: string; when: string; how: string; pairing: string }[] = [
  { name: 'Vitamin C', when: 'Morning', how: 'L-ascorbic acid 10–15% to start, up to 20%. Under sunscreen.', pairing: 'Pairs well with sunscreen and niacinamide. Keep retinol for the evening.' },
  { name: 'Niacinamide', when: 'Morning or night, any day', how: '4–5% is enough for most skin; up to 10% if tolerated.', pairing: 'Gets along with almost everything. Use it on retinol-free nights to calm skin.' },
  { name: 'Retinol', when: 'Night only', how: '0.1–0.3% to start. Pea-sized, dry skin, moisturise after.', pairing: 'Not with AHA/BHA or benzoyl peroxide the same night. Sunscreen the next morning.' },
];

function Setup({ onSave, initial }: { onSave: (skin: Skin, exp: Experience) => void; initial?: { skin: Skin; experience: Experience } }) {
  const [skin, setSkin] = useState<Skin>(initial?.skin ?? 'normal');
  const [exp, setExp] = useState<Experience>(initial?.experience ?? 'new');
  return (
    <Card className="p-4 space-y-4">
      <div role="group" aria-label="Skin type" className="space-y-2">
        <p className="text-sm font-medium">Your skin type</p>
        <div className="flex flex-wrap gap-2">{SKINS.map(s => <Chip key={s.value} selected={skin === s.value} onClick={() => setSkin(s.value)}>{s.label}</Chip>)}</div>
      </div>
      <div role="group" aria-label="Retinol experience" className="space-y-2">
        <p className="text-sm font-medium">Experience with retinol</p>
        <div className="space-y-2">{EXPERIENCES.map(e => (
          <button key={e.value} type="button" aria-pressed={exp === e.value} onClick={() => setExp(e.value)}
            className={cn('press w-full text-left rounded-xl px-3 py-2', exp === e.value ? 'bg-accent-soft' : 'bg-muted')}>
            <span className="block text-sm font-medium">{e.label}</span><span className="block text-xs text-ink-2">{e.hint}</span>
          </button>))}
        </div>
      </div>
      <Button block onClick={() => onSave(skin, exp)}>{initial ? 'Save changes' : 'Start my routine'}</Button>
    </Card>
  );
}

export default function SkincarePage() {
  const { ctx, today, minutesNow } = useSettings();
  const { tables } = useApp();
  const s = useSkincare();
  const [period, setPeriod] = useState<Period>(minutesNow < 15 * 60 ? 'am' : 'pm');
  const [selectedDate, setSelectedDate] = useState<LocalDate>(today);
  const [editing, setEditing] = useState(false);
  const [editRoutine, setEditRoutine] = useState(false);
  const [tickedByKey, setTickedByKey] = useState<Record<string, string[]>>({});
  const weekday = weekdayOf(selectedDate);
  const todayWeekday = weekdayOf(today);
  const isToday = selectedDate === today;
  const isFuture = selectedDate > today;
  const dayLabel = isToday ? 'Today' : weekdayName(weekday, true);
  const monday = startOfWeek(selectedDate, 1);

  /** Save the steps, and sync any linked inventory items' routine (AM/PM/both) + routineDays so Inventory reflects it too. */
  const saveRoutines = (next: Routines, message = 'Routine saved') => {
    const before = s.custom ? s.routines : null;
    setSkincareRoutines(ctx, next);
    const byItem = new Map<string, { am: boolean; pm: boolean; days: Set<number> }>();
    for (const st of next.am) {
      if (!st.itemId) continue;
      const cur = byItem.get(st.itemId) ?? { am: false, pm: false, days: new Set<number>() };
      cur.am = true;
      daysOf(st).forEach((d) => cur.days.add(d));
      byItem.set(st.itemId, cur);
    }
    for (const st of next.pm) {
      if (!st.itemId) continue;
      const cur = byItem.get(st.itemId) ?? { am: false, pm: false, days: new Set<number>() };
      cur.pm = true;
      daysOf(st).forEach((d) => cur.days.add(d));
      byItem.set(st.itemId, cur);
    }
    const itemOps = [];
    for (const item of tables.items) {
      if (item.archived) continue;
      const entry = byItem.get(item.id);
      if (entry) {
        const nextRoutine = entry.am && entry.pm ? 'both' : entry.am ? 'am' : 'pm';
        const sortedDays = [...entry.days].sort((a, b) => a - b);
        const nextDaysStr = sortedDays.length > 0 && sortedDays.length < 7 ? sortedDays.map((d) => WEEKDAYS[d]).join(',') : '';
        if (item.routine !== nextRoutine || (item.routineDays ?? '') !== nextDaysStr) {
          itemOps.push({
            t: 'upsert' as const,
            table: 'items' as const,
            row: { id: item.id, routine: nextRoutine, routineDays: nextDaysStr },
          });
        }
      }
    }
    if (itemOps.length) commit(itemOps);
    toast(message, { kind: 'success', action: { label: 'Undo', run: () => setSkincareRoutines(ctx, before) } });
  };

  const save = (skin: Skin, experience: Experience) => {
    // Changing retinol frequency restarts the four-week clock used for step-up advice.
    const changed = experience !== s.cfg.experience || skin !== s.cfg.skin || !s.cfg.since;
    setSkincare(ctx, { skin, experience, ...(changed ? { since: today } : {}) });
    ensureSkincareHabits(ctx);
    setEditing(false);
    toast('Skincare routine saved', { kind: 'success' });
  };

  if (!s.configured) {
    return (
      <div className="space-y-5">
        <MeHeader title="Skincare" subtitle="A day and a night routine, with vitamin C, niacinamide and retinol rotated for you." />
        <Setup onSave={save} />
        <MyProducts period={period === 'bath' ? 'am' : period} weekday={todayWeekday} />
      </div>
    );
  }

  const state = s.on(period, selectedDate);
  const rawSteps = period === 'bath' ? (s.routines.bath ?? defaultBathSteps()) : s.routines[period];
  const steps = stepsOn(rawSteps, weekday, period === 'bath' ? false : s.paused);
  const night = mainActive(s.routines.pm, weekday, s.paused);
  const heading =
    period === 'am'
      ? 'Morning routine'
      : period === 'bath'
        ? 'Bath & body routine'
        : night === 'retinol'
          ? 'Night routine: retinol night'
          : s.paused
            ? 'Night routine: recovery (retinol paused)'
            : night === 'aha_bha'
              ? 'Night routine: exfoliating night'
              : 'Night routine: recovery night';
  const step = nextExperience(s.cfg);
  const general = s.suggestions.filter(x => x.level !== 'info' || x.id === 'wait');
  const moreTips = s.suggestions.filter(x => !general.includes(x));

  return (
    <div className="space-y-5">
      <MeHeader title="Skincare" subtitle={`${retinolNights(s.cfg)} retinol nights a week, vitamin C ${s.cfg.skin === 'sensitive' ? 'every other morning' : 'every morning'}.`} />

      {/* Unified card: Your week + Day/Night/Bath switcher + Routine for the selected day */}
      <Card className="p-4 space-y-4">
        <WeekStrip
          embedded
          cfg={s.cfg}
          on={(p, d) => s.on(p, d)}
          routines={s.routines}
          paused={s.paused}
          selectedDate={selectedDate}
          onSelectDay={(date, _w, pickedPeriod) => {
            setSelectedDate(date);
            if (pickedPeriod) setPeriod(pickedPeriod);
          }}
        />

        <div className="border-t border-line pt-3">
          <Segmented
            label="Routine"
            value={period}
            onChange={setPeriod}
            options={[
              { value: 'am', label: <span className="inline-flex items-center gap-1.5"><Sun size={16} aria-hidden /> Day</span> },
              { value: 'pm', label: <span className="inline-flex items-center gap-1.5"><Moon size={16} aria-hidden /> Night</span> },
              { value: 'bath', label: <span className="inline-flex items-center gap-1.5"><Droplets size={16} aria-hidden /> Bath & body</span> },
            ]}
          />
        </div>

        <div className="space-y-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 flex-1 tracking-tight text-lg font-semibold">{heading}</h2>
            <label className="inline-flex items-center">
              <span className="sr-only">Selected day</span>
              <select
                aria-label="Selected day"
                value={weekday}
                onChange={(e) => {
                  const targetW = Number(e.target.value);
                  const idx = WEEK_ORDER.indexOf(targetW);
                  if (idx >= 0) setSelectedDate(addDays(monday, idx));
                }}
                className="h-8 rounded-full bg-muted px-2.5 text-xs font-semibold text-accent outline-none"
              >
                {WEEK_ORDER.map((w) => (
                  <option key={w} value={w}>
                    {w === todayWeekday && selectedDate === today ? `Today (${weekdayName(w)})` : weekdayName(w, true)}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" variant="soft" icon={<Pencil size={16} aria-hidden />} onClick={() => setEditRoutine(true)}>
              Edit
            </Button>
          </div>

          {steps.length === 0 ? (
            <p className="text-sm text-ink-2">No steps for {dayLabel.toLowerCase()}. Tap Edit to add your own.</p>
          ) : (
            <ol className="space-y-2.5">
              {steps.map((st, i) => {
                const sub = stepSummary(st);
                const slotKey = `${selectedDate}:${period}`;
                const manualTicks = tickedByKey[slotKey] ?? [];
                const isStepTicked = state.done || manualTicks.includes(st.id);
                const toggleStepTick = () => {
                  if (isFuture) return;
                  if (state.done) {
                    // Un-ticking one step when the whole routine was marked done un-marks the routine and leaves the other steps ticked
                    const others = steps.filter((x) => x.id !== st.id).map((x) => x.id);
                    setTickedByKey((prev) => ({ ...prev, [slotKey]: others }));
                    logSkincare(ctx, period, selectedDate, 'none');
                    return;
                  }
                  const nextTicks = manualTicks.includes(st.id)
                    ? manualTicks.filter((id) => id !== st.id)
                    : [...manualTicks, st.id];
                  setTickedByKey((prev) => ({ ...prev, [slotKey]: nextTicks }));
                  // When every step in this routine is ticked, automatically mark the whole routine done!
                  if (steps.every((x) => nextTicks.includes(x.id))) {
                    logSkincare(ctx, period, selectedDate, 'done');
                  }
                };
                return (
                  <li key={st.id} className="flex items-start gap-3">
                    <button
                      type="button"
                      disabled={isFuture}
                      aria-pressed={isStepTicked}
                      aria-label={`Step ${i + 1}: ${st.title}, ${isStepTicked ? 'ticked' : 'tap to tick'}`}
                      onClick={toggleStepTick}
                      className={cn(
                        'press mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold transition-colors',
                        isStepTicked ? 'bg-accent text-accent-ink' : 'bg-muted text-ink',
                      )}
                    >
                      {isStepTicked ? <Check size={15} strokeWidth={2.75} aria-hidden /> : i + 1}
                    </button>
                    <button
                      type="button"
                      disabled={isFuture}
                      onClick={toggleStepTick}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className={cn('font-medium text-sm transition-colors', isStepTicked && 'text-ink-2 line-through decoration-1')}>{st.title}</p>
                      {sub && <p className="text-xs text-accent">{sub}</p>}
                      {st.note && <p className="text-xs text-ink-2">{st.note}</p>}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              icon={<Check size={18} />}
              disabled={isFuture}
              variant={state.done ? 'secondary' : 'primary'}
              onClick={() => {
                const slotKey = `${selectedDate}:${period}`;
                if (state.done) {
                  setTickedByKey((prev) => ({ ...prev, [slotKey]: [] }));
                  logSkincare(ctx, period, selectedDate, 'none');
                } else {
                  setTickedByKey((prev) => ({ ...prev, [slotKey]: steps.map((x) => x.id) }));
                  logSkincare(ctx, period, selectedDate, 'done');
                }
              }}
            >
              {isFuture
                ? `Scheduled for ${weekdayName(weekday, true)}`
                : state.done
                  ? `Done${isToday ? '' : ` on ${weekdayName(weekday)}`}. Tap to undo`
                  : `Mark ${isToday ? '' : `${weekdayName(weekday)} `}${period === 'am' ? 'morning' : period === 'pm' ? 'night' : 'bath & body'} done`}
            </Button>
            {period !== 'bath' && state.done && !isFuture && (
              <Chip selected={state.irritated} onClick={() => logSkincare(ctx, period, selectedDate, state.irritated ? 'done' : 'irritated')}>
                Skin felt irritated
              </Chip>
            )}
          </div>
        </div>
      </Card>

      <RoutineEditor
        open={editRoutine}
        onClose={() => setEditRoutine(false)}
        routines={s.routines}
        cfg={s.cfg}
        initialPeriod={period}
        initialDay={weekday}
        onSave={r => { saveRoutines(r); setEditRoutine(false); }}
      />

      {period !== 'bath' && <MyProducts period={period} weekday={weekday} />}

      <Section title="Suggestions">
        <div className="space-y-2">
        <RoutineTips routines={s.routines} cfg={s.cfg} onApply={(next, tip) => saveRoutines(next, `${tip.apply?.label ?? 'Change'} done`)} />
        <ul className="space-y-2">
          {general.map(x => (
            <li key={x.id} className={cn('rounded-xl px-3 py-2.5 text-sm space-y-2', x.level === 'warn' ? 'bg-warn-soft text-warn' : x.level === 'good' ? 'bg-accent-soft text-accent' : 'bg-muted text-ink')}>
              <p>{x.text}</p>
              {x.action === 'step_up' && step && <Button size="sm" onClick={() => save(s.cfg.skin, step)}>Go up to {retinolNights({ ...s.cfg, experience: step })} nights</Button>}
            </li>
          ))}
        </ul>
        <AskAiReview routines={s.routines} cfg={s.cfg} />
        {moreTips.length > 0 && (
          <details className="group rounded-xl bg-muted px-3 text-sm">
            <summary className="press flex min-h-11 cursor-pointer list-none items-center font-medium">More tips<span className="ml-auto text-xs text-ink-2">{moreTips.length}</span></summary>
            <ul className="divide-y divide-line pb-1">{moreTips.map(x => <li key={x.id} className="py-2.5">{x.text}</li>)}</ul>
          </details>
        )}
        </div>
      </Section>

      <Section title="The three actives">
        <ul className="space-y-2">{GUIDE.map(g => (
          <li key={g.name}><Card className="p-3 space-y-0.5"><p className="font-semibold text-sm">{g.name} <span className="font-normal text-ink-2">· {g.when}</span></p><p className="text-xs text-ink-2">{g.how}</p><p className="text-xs text-ink-2">{g.pairing}</p></Card></li>))}
        </ul>
      </Section>

      <Section title="Your skin">
        {editing ? <Setup onSave={save} initial={s.cfg} /> : <Button variant="secondary" block onClick={() => setEditing(true)}>Change skin type or retinol level</Button>}
      </Section>
    </div>
  );
}
