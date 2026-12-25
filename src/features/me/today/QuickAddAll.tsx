import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, ListTodo, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/features/me/ui/Button';
import { Chip, TextInput } from '@/features/me/ui/Field';
import { Card } from '@/features/me/ui/Card';
import { useHabitData } from '@/features/me/habits/habitData';
import { addPlan, clearCompletion, deletePlan, logHabitValue, setCompletion } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { formatDate, formatTime } from '@/lib/me/dates';
import { resolveClarification, type ParsedQuickAdd } from '@/lib/me/quickAdd';
import { routeQuickText, type QuickRoute } from '@/lib/me/quickRoute';
import { toast } from '@/lib/me/toast';
import { parseQuickLog } from '@/lib/food/parser';
import { ReviewSheet, type ReviewState } from '@/pages/food/ReviewSheet';
import { TZ, useFood } from '@/pages/food/useFood';
import { useHoldToTalk } from '@/pages/food/useHoldToTalk';
import { HoldMicButton, RecordingOverlay, VoiceSheet } from '@/pages/food/VoiceLog';
import { remoteConfig } from '@/app/state';
import { whisperHint } from '@/lib/voice';

const ICON = { habit: CheckCircle2, food: UtensilsCrossed, plan: ListTodo } as const;

/**
 * One box for everything on Today: type (or say) what happened or what's next, see where it will
 * go, then save. "did yoga" ticks a habit, "nasi lemak rm5" opens the food / spend review,
 * "call mum tomorrow 7pm" adds a to-do.
 */
export function QuickAddAll({ placeholder, flat, onSaved }: { placeholder?: string; /** No card of its own (inside a sheet). */ flat?: boolean; /** Something was saved, or its review was closed. */ onSaved?: () => void } = {}) {
  const { ctx, today, dateFormat, timeFormat } = useSettings();
  const data = useHabitData();
  const { memberId, myFoods, foodRows, profile } = useFood();
  const [text, setText] = useState('');
  const [resolved, setResolved] = useState<ParsedQuickAdd | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const source = useRef<'text' | 'voice'>('text');

  // Hold-to-talk: live words while holding, Whisper on release, then fix the text and Save.
  const [voiceOpen, setVoiceOpen] = useState(false);
  const hint = useMemo(() => whisperHint([...data.active.map((h) => h.name), ...myFoods.map((f) => f.name)]), [data.active, myFoods]);
  const voice = useHoldToTalk({ lang: profile?.voiceLang, cfg: remoteConfig(), hint, onFinish: () => setVoiceOpen(true) });

  const routeFor = (t: string): QuickRoute => routeQuickText(t, {
    habits: data.active,
    today, dateFormat, timeFormat,
    parseFood: s => parseQuickLog(s, { now: Date.now(), tz: TZ, customFoods: myFoods }),
    currentValue: (id, date) => data.mapFor(id).get(date)?.value ?? 0,
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const route = useMemo<QuickRoute>(() => routeFor(text), [text, data, today, dateFormat, timeFormat, myFoods]);

  const plan = route.kind === 'plan' ? (resolved ?? route.parsed) : null;
  const pending = plan?.clarifications[0];
  const canSave = route.kind !== 'empty' && !pending;

  function reset() {
    setText(''); setResolved(null); source.current = 'text';
  }

  function save(p: ParsedQuickAdd | null = plan, r: QuickRoute = route, raw: string = text) {
    if (r.kind === 'empty') return;
    if (r.kind === 'food') {
      setReview({ drafts: r.drafts, source: source.current, transcript: raw.trim() });
      reset();
      return;
    }
    if (r.kind === 'habit') {
      const { habit, date, amount } = r;
      const cur = data.mapFor(habit.id).get(date);
      if (amount !== null && habit.target_value) {
        const before = cur?.value ?? 0;
        logHabitValue(ctx, habit, date, Math.round((before + amount) * 100) / 100);
        toast(`Logged ${amount}${habit.target_unit ? ' ' + habit.target_unit : ''} for “${habit.name}”`, {
          kind: 'success', action: { label: 'Undo', run: () => logHabitValue(ctx, habit, date, before) },
        });
      } else if (cur?.status === 'done') {
        toast(`“${habit.name}” is already ticked${date === today ? ' today' : ''}.`, { kind: 'info' });
      } else {
        setCompletion(ctx, habit, date, { status: 'done', value: habit.target_value });
        toast(`Ticked “${habit.name}”`, { kind: 'success', action: { label: 'Undo', run: () => clearCompletion(ctx, habit.id, date) } });
      }
      reset();
      onSaved?.();
      return;
    }
    if (!p || !p.title.trim() || p.clarifications.length > 0) return;
    const added = addPlan(ctx, {
      title: p.title, kind: 'task', plan_date: p.date ?? today, all_day: false, start_time: p.startTime, end_time: null,
      priority: p.priority, category: p.category,
    });
    toast(`Added “${added.title}”`, { kind: 'success', detail: formatDate(added.plan_date, dateFormat), action: { label: 'Undo', run: () => deletePlan(ctx, added.id) } });
    reset();
    onSaved?.();
  }

  /** Save from the voice sheet. A to-do that still needs a question answered goes back to the box. */
  function saveVoice(t: string) {
    setVoiceOpen(false);
    voice.reset();
    source.current = 'voice';
    const r = routeFor(t);
    if (r.kind === 'plan' && r.parsed.clarifications.length > 0) {
      setText(t);
      setResolved(null);
      return;
    }
    save(r.kind === 'plan' ? r.parsed : null, r, t);
  }

  const Icon = route.kind === 'empty' ? null : ICON[route.kind];

  return (
    <Card className={flat ? 'space-y-2' : 'p-3 space-y-2'}>
      <form onSubmit={e => { e.preventDefault(); if (canSave) save(); }} className="flex gap-2">
        <div className="flex-1 relative">
          <TextInput aria-label="Quick add: a to-do, a habit tick, food or a spend" value={text}
            onChange={e => { source.current = 'text'; setText(e.target.value); setResolved(null); }}
            enterKeyHint="done" autoCapitalize="sentences" maxLength={300} className="border-transparent! bg-muted!"
            placeholder={placeholder ?? 'nasi lemak rm5, or call mum tmr 7pm'} />
        </div>
        {/* The mic while the box is empty, Save once there is something to save. */}
        {voice.supported && !text.trim() && <HoldMicButton voice={voice} size="sm" />}
        {(text.trim() || !voice.supported) && <Button type="submit" variant={canSave ? 'primary' : 'secondary'} disabled={!canSave}>Save</Button>}
      </form>

      {route.kind !== 'empty' && !pending && Icon && (
        <div aria-live="polite" className="flex">
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-accent-soft text-accent px-3 py-1 text-xs font-medium">
            <Icon size={14} aria-hidden className="shrink-0" />
            <span className="truncate">{route.kind === 'plan' && plan
              ? `To-do: ${plan.title}, ${formatDate(plan.date ?? today, dateFormat)}${plan.startTime ? ' ' + formatTime(plan.startTime, timeFormat) : ''}`
              : route.label}</span>
          </span>
        </div>
      )}

      {pending && plan && (
        <div role="group" aria-label="Clarify" className="rounded-xl bg-accent-soft px-3 py-2.5 space-y-2">
          <p className="text-sm font-medium text-ink">{pending.question}</p>
          <div className="flex flex-wrap gap-2">
            {pending.options.length > 0 ? pending.options.map((o, i) => (
              <Chip key={o.label} onClick={() => {
                const next = resolveClarification(plan, 0, i);
                setResolved(next);
                if (next.clarifications.length === 0) save(next);
              }}>{o.label}</Chip>
            )) : (
              <Chip onClick={() => save({ ...plan, clarifications: [] })}>Add without a date</Chip>
            )}
          </div>
        </div>
      )}

      {voice.hint && !voiceOpen && <p role="status" className="text-xs font-medium text-accent">{voice.hint}. Press and hold the mic while you speak.</p>}
      {voice.error && !voiceOpen && <p className="text-xs text-warn">{voice.error}</p>}
      {voiceOpen && (
        <VoiceSheet
          voice={voice}
          onClose={() => { setVoiceOpen(false); voice.reset(); }}
          onLog={saveVoice}
          title="Quick add"
          logLabel="Save"
          placeholder="did yoga, nasi lemak rm5, call mum tmr 7pm"
          note="Fix any words, then tap Save. Habits get ticked, food and prices open the check, anything else becomes a to-do."
        />
      )}
      {!voiceOpen && <RecordingOverlay voice={voice} />}
      {review && <ReviewSheet state={review} memberId={memberId} myFoods={myFoods} foodRows={foodRows} onClose={() => { setReview(null); onSaved?.(); }} />}
    </Card>
  );
}
