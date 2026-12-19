import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Wand2, X } from 'lucide-react';
import { Sheet } from '@/features/me/ui/Sheet';
import { Button, IconButton } from '@/features/me/ui/Button';
import { DateField, TextArea, TextInput } from '@/features/me/ui/Field';
import { Card } from '@/features/me/ui/Card';
import { useConfirm } from '@/features/me/ui/Confirm';
import { useRows } from '@/lib/me/data';
import { selectOnFocusProps } from '@/lib/decimal';
import { useSettings } from '@/lib/me/data';
import { deleteWorkout, finishWorkout, moveWorkout, reopenWorkout, saveWorkoutLog, setWorkoutKcal, toSessionData } from '@/lib/me/actions';
import { estimateKcal, memberWeightKg, savedKcal } from '@/lib/me/workout/kcal';
import { useApp } from '@/app/state';
import { addDays } from '@/lib/me/dates';
import { toast } from '@/lib/me/toast';
import { amount, muscleLabel, type Place } from '@/lib/me/workout/catalog';
import { GOALS, parsePlan } from '@/lib/me/workout/goals';
import { parseLog, resolve, setsPerMuscle, suggestProgression, type LoggedExercise, type WorkoutSet } from '@/lib/me/workout/analysis';
import { ExercisePicker } from './ExercisePicker';

const kgText = (kg: number) => (kg > 0 ? ` at ${kg} kg` : '');

/** A number box that keeps what you type until you leave it, so "7." or an empty box never gets rewritten under your finger. */
function NumInput({ value, onCommit, label, max, decimal }: { value: number; onCommit: (n: number) => void; label: string; max: number; decimal?: boolean }) {
  const show = (v: number) => (v ? String(v) : '');
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  const commit = () => {
    const t = text.trim();
    const n = t === '' ? 0 : Number(t.replace(',', '.'));
    if (Number.isFinite(n) && n >= 0 && n <= max) onCommit(decimal ? Math.round(n * 100) / 100 : Math.round(n));
    else setText(show(value));
  };
  return (
    <input
      aria-label={label} name={label} autoComplete="off" inputMode={decimal ? 'decimal' : 'numeric'} enterKeyHint="done" {...selectOnFocusProps} value={text} placeholder="0"
      onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      className="w-full min-h-11 text-center tabular-nums bg-muted text-ink rounded-xl outline-none"
    />
  );
}

/** Calories burned: empty = use the estimate (shown as the placeholder). */
function KcalField({ saved, estimate, onCommit }: { saved: number | null; estimate: number; onCommit: (n: number | null) => void }) {
  const [text, setText] = useState(saved !== null ? String(saved) : '');
  useEffect(() => setText(saved !== null ? String(saved) : ''), [saved]);
  const commit = () => {
    const t = text.trim();
    if (t === '') { if (saved !== null) onCommit(null); return; }
    const n = Number(t.replace(',', '.'));
    if (Number.isFinite(n) && n >= 0 && n <= 5000) { if (Math.round(n) !== saved) onCommit(Math.round(n)); }
    else setText(saved !== null ? String(saved) : '');
  };
  return (
    <TextInput label="Calories burned (optional)" inputMode="numeric" {...selectOnFocusProps} value={text} placeholder={estimate > 0 ? `About ${estimate} kcal…` : 'kcal'}
      onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      hint={saved !== null ? 'Your number. Clear it to use the estimate.' : estimate > 0 ? 'Estimated from the time and your weight. Type your own (e.g. from your watch) to change it.' : 'Filled in from the workout time when you finish. Or type your own.'} />
  );
}

export function SessionSheet({ id, place, onClose }: { id: string | null; place: Place; onClose: () => void }) {
  const { ctx, today, profile } = useSettings();
  const { tables } = useApp();
  const { plan } = parsePlan(profile.onboarding.workout);
  const rows = useRows('workout_sessions');
  const confirm = useConfirm();
  const [picking, setPicking] = useState(false);
  const row = id ? rows.find(r => r.id === id) ?? null : null;
  const exercises = useMemo(() => parseLog(row?.log), [row?.log]);

  // History and weekly volume exclude this workout, so "last time" and the set suggestion mean the previous sessions.
  const others = useMemo(() => rows.filter(r => r.id !== id).map(toSessionData), [rows, id]);
  const week = useMemo(() => setsPerMuscle(others, addDays(today, -6), today), [others, today]);

  if (!row) return <Sheet open={false} onClose={onClose} title="Workout">{null}</Sheet>;
  const done = !!row.finished_at;
  const elapsed = Math.round((Date.now() - Date.parse(row.created_at)) / 60000);
  const kcalMins = row.duration_min ?? (!done && elapsed > 0 && elapsed <= 240 ? elapsed : null);

  const save = (next: LoggedExercise[]) => saveWorkoutLog(ctx, row.id, next);
  const setSets = (ei: number, sets: WorkoutSet[]) => save(exercises.map((e, i) => (i === ei ? { ...e, sets } : e)));
  const suggestion = (e: LoggedExercise) => suggestProgression(e.ex, others, today, week[resolve(e)?.primary ?? 'chest'], plan);

  function finish() {
    const mins = (Date.now() - Date.parse(row!.created_at)) / 60000;
    const res = finishWorkout(ctx, row!.id, mins > 0 && mins <= 240 ? mins : null);
    if (!res) { toast('Log at least one set first.', { kind: 'info' }); return; }
    toast(!res.habit ? 'Workout finished' : res.created ? `Workout finished. Added a “${res.habit}” habit and ticked it.` : `Workout finished. “${res.habit}” ticked in Habits.`, { kind: 'success' });
    onClose();
  }

  async function remove() {
    if (!(await confirm({ title: 'Delete this workout?', message: 'The sets you logged will be removed and no longer count toward your analysis.', confirmLabel: 'Delete', danger: true }))) return;
    deleteWorkout(ctx, row!.id); onClose();
  }

  return (
    <>
      <Sheet open={!!id} onClose={onClose} title={done ? 'Workout' : 'Workout in progress'} wide
        footer={<div className="flex gap-3">
          <IconButton label="Delete workout" variant="secondary" onClick={remove}><Trash2 size={18} /></IconButton>
          {done ? <><Button variant="secondary" className="flex-1" onClick={() => reopenWorkout(ctx, row.id)}>Edit again</Button><Button className="flex-1" onClick={onClose}>Done</Button></>
            : <Button className="flex-1" onClick={finish}>Finish workout</Button>}
        </div>}>
        <div className="space-y-4">
          <DateField label="Date" value={row.local_date} max={today} clearable={false} onChange={iso => { if (iso) moveWorkout(ctx, row.id, iso); }}
            hint={row.local_date === today ? undefined : 'Back-dated. It counts on this day.'} />
          <TextInput label="Name" defaultValue={row.title} key={row.id} maxLength={80}
            onBlur={e => { if (e.target.value.trim() !== row.title) saveWorkoutLog(ctx, row.id, exercises, { title: e.target.value }); }} />

          {exercises.length === 0 && <p className="text-sm text-ink-2 text-center py-3">Add your first exercise to begin.</p>}

          {exercises.map((e, ei) => {
            const r = resolve(e);
            const sug = suggestion(e);
            return (
              <Card key={`${e.ex}-${ei}`} className="p-3 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{r?.name ?? e.name ?? e.ex}</p>
                    {r && <p className="text-xs text-ink-2">{muscleLabel(r.primary)}{r.secondary.length ? ` · also ${r.secondary.map(muscleLabel).join(', ').toLowerCase()}` : ''}</p>}
                  </div>
                  <IconButton label={`Remove ${r?.name ?? 'exercise'}`} className="-mr-2 -mt-1" onClick={() => { const before = exercises; save(exercises.filter((_, i) => i !== ei)); toast(`Removed ${r?.name ?? 'exercise'}`, { action: { label: 'Undo', run: () => save(before) } }); }}><X size={18} aria-hidden /></IconButton>
                </div>

                <div className="rounded-xl bg-accent-soft text-accent px-3 py-2 text-sm">
                  <p className="font-semibold">{sug.headline}</p>
                  {sug.tag !== 'start' && <p className="text-xs mt-0.5 tabular-nums">Target: {sug.sets} × {amount(sug.reps, sug.unit)}{sug.kg > 0 ? ` at ${sug.kg} kg` : ''}</p>}
                  <p className="text-xs mt-0.5">Rest {GOALS[plan.goal].rest} between sets.</p>
                  <ul className="text-xs mt-1 space-y-0.5 text-ink/80">{sug.reasons.map((t, i) => <li key={i}>{t}</li>)}</ul>
                </div>

                {e.sets.length > 0 && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[2rem_1fr_1fr_2.75rem] gap-2 text-xs text-ink-2 text-center px-0.5">
                      <span>Set</span><span>kg</span><span>{sug.unit === 'sec' ? 'Seconds' : 'Reps'}</span><span />
                    </div>
                    {e.sets.map((s, si) => (
                      <div key={si} className="grid grid-cols-[2rem_1fr_1fr_2.75rem] gap-2 items-center">
                        <span className="text-sm text-ink-2 text-center tabular-nums">{si + 1}</span>
                        <NumInput decimal max={1000} label={`Set ${si + 1} weight in kilograms`} value={s.kg} onCommit={kg => setSets(ei, e.sets.map((x, i) => (i === si ? { ...x, kg } : x)))} />
                        <NumInput max={1000} label={`Set ${si + 1} ${sug.unit === 'sec' ? 'seconds' : 'reps'}`} value={s.reps} onCommit={reps => setSets(ei, e.sets.map((x, i) => (i === si ? { ...x, reps } : x)))} />
                        <IconButton label={`Remove set ${si + 1}`} onClick={() => { const before = exercises; setSets(ei, e.sets.filter((_, i) => i !== si)); toast(`Removed set ${si + 1}`, { action: { label: 'Undo', run: () => save(before) } }); }}><X size={16} aria-hidden /></IconButton>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<Plus size={16} />}
                    onClick={() => { const last = e.sets[e.sets.length - 1]; setSets(ei, [...e.sets, last ? { ...last } : { reps: sug.reps, kg: sug.kg }]); }}>Add set</Button>
                  {e.sets.length === 0 && sug.tag !== 'start' && (
                    <Button size="sm" variant="soft" icon={<Wand2 size={16} />}
                      onClick={() => setSets(ei, Array.from({ length: sug.sets }, () => ({ reps: sug.reps, kg: sug.kg })))}>
                      Fill target: {sug.sets} × {amount(sug.reps, sug.unit)}{kgText(sug.kg)}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}

          <Button variant="secondary" block icon={<Plus size={18} />} onClick={() => setPicking(true)}>Add exercise</Button>
          <KcalField key={`k-${row.id}`} saved={savedKcal(row.log)} estimate={estimateKcal(kcalMins, memberWeightKg(tables, ctx.userId))}
            onCommit={n => setWorkoutKcal(ctx, row.id, n)} />
          <TextArea label="Notes (optional)" defaultValue={row.note ?? ''} key={`n-${row.id}`} rows={2} maxLength={1000}
            onBlur={e => { if ((row.note ?? '') !== e.target.value.trim()) saveWorkoutLog(ctx, row.id, exercises, { note: e.target.value }); }} />
        </div>
      </Sheet>
      <ExercisePicker open={picking} place={place} onClose={() => setPicking(false)} onPick={e => save([...exercises, e])} />
    </>
  );
}
