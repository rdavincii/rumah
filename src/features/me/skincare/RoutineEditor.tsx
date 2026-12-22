import { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Droplets, Moon, Plus, Sun, Trash2 } from 'lucide-react';
import { InventoryItemSelect } from '@/components/InventoryItemSelect';
import { SORT_ITEM, SortableList } from '@/components/Sortable';
import { Button } from '@/features/me/ui/Button';
import { Chip, Field, Segmented, Select, TextInput } from '@/features/me/ui/Field';
import { Sheet } from '@/features/me/ui/Sheet';
import { cn } from '@/features/me/ui/cn';
import { weekdayName } from '@/lib/me/dates';
import type { SkincareConfig } from '@/lib/me/skincare';
import {
  KINDS, STEP_ACTIVES, STEP_ACTIVE_NAME, daysOf, defaultBathSteps, defaultRoutines, guessKind, newStepId, niacinamideMorning, runsOn, stepActive,
  type CustomStep, type Period, type Routines, type StepActive, type StepKind,
} from '@/lib/me/skincareRoutine';
import { RoutineTips } from './RoutineCheck';

const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** Drop unnamed steps, trim names and guess the type of steps left as "Other". */
const tidy = (r: Routines): Routines => {
  const fix = (list: CustomStep[]) => list.filter(s => s.title.trim()).map(s => ({
    ...s, title: s.title.trim(), kind: s.kind === 'other' ? guessKind(`${s.title} ${s.product ?? ''}`) : s.kind,
  }));
  return { am: fix(r.am), pm: fix(r.pm), bath: fix(r.bath ?? defaultBathSteps()) };
};

/** "Mon, Wed, Fri" or "Every day". */
export function daysLabel(s: CustomStep): string {
  const d = daysOf(s);
  return d.length === 7 ? 'Every day' : WEEK.filter(w => d.includes(w)).map(w => weekdayName(w)).join(', ');
}

/** One line under a step: product, active, days. */
export function stepSummary(s: CustomStep): string {
  const a = stepActive(s);
  const d = daysOf(s);
  const aName = a && !`${s.title} ${s.product ?? ''}`.toLowerCase().includes(STEP_ACTIVE_NAME[a].toLowerCase()) ? STEP_ACTIVE_NAME[a] : '';
  return [s.product && s.product !== s.title ? s.product : '', aName, d.length < 7 ? daysLabel(s) : ''].filter(Boolean).join(' · ');
}

/** Toggle whether `step` runs on `weekday` (0 = Sun .. 6 = Sat). */
export function toggleStepWeekday(step: CustomStep, weekday: number): CustomStep {
  const cur = daysOf(step);
  const has = cur.includes(weekday);
  const next = has ? cur.filter(d => d !== weekday) : [...cur, weekday].sort((a, b) => a - b);
  return { ...step, days: next.length >= 7 ? [] : next };
}

function StepForm({ step, onChange, onRemove, onDone }: {
  step: CustomStep; onChange: (s: CustomStep) => void; onRemove: () => void; onDone: () => void;
}) {
  const days = daysOf(step);
  const toggleDay = (w: number) => {
    // From "Every day", tapping a day starts a schedule with just that day.
    if (days.length === 7) { onChange({ ...step, days: [w] }); return; }
    const next = days.includes(w) ? days.filter(d => d !== w) : [...days, w];
    if (next.length === 0) return;   // keep at least one day; "Every day" resets
    onChange({ ...step, days: next.length >= 7 ? [] : next.sort() });
  };
  const activeValue = step.active === null ? 'none' : step.active ?? '';
  const guessed = step.active === undefined ? stepActive(step) : null;

  return (
    <div className="space-y-4">
      <button type="button" onClick={onDone} className="press -ml-1 flex min-h-11 items-center gap-1 text-[17px] text-accent">
        <ChevronLeft size={20} aria-hidden /> All steps
      </button>
      <TextInput label="Step name" value={step.title} maxLength={60} autoComplete="off" placeholder="For example Niacinamide serum" onChange={e => onChange({ ...step, title: e.target.value })} />
      <Field label="Product" hint="Type to search your inventory, or tap the box icon to browse.">
        <InventoryItemSelect
          valueId={step.itemId}
          valueText={step.product ?? ''}
          categories={['skincare', 'bath', 'toiletries']}
          placeholder="Search your inventory or type product…"
          ariaLabel="Product"
          onSelect={(item) => onChange({ ...step, product: item ? item.name : null, itemId: item ? item.id : null })}
          onTextChange={(text, matched) => onChange({ ...step, product: text || null, itemId: matched?.id ?? null })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Select label="Type" value={step.kind} onChange={e => onChange({ ...step, kind: e.target.value as StepKind })}>
          {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
        </Select>
        <Select
          label="Active" value={activeValue}
          onChange={e => { const v = e.target.value; onChange({ ...step, active: v === 'none' ? null : v === '' ? undefined : v as StepActive }); }}
        >
          <option value="">{guessed ? `Auto (${STEP_ACTIVE_NAME[guessed]})` : 'Auto'}</option>
          <option value="none">None</option>
          {STEP_ACTIVES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
        </Select>
      </div>
      <div role="group" aria-label="Days" className="space-y-2">
        <p className="text-sm font-medium">Days</p>
        <div className="flex flex-wrap gap-2">
          <Chip selected={days.length === 7} onClick={() => onChange({ ...step, days: [] })}>Every day</Chip>
          {WEEK.map(w => (
            <Chip key={w} selected={days.length < 7 && days.includes(w)} aria-label={weekdayName(w, true)} onClick={() => toggleDay(w)}
              className="min-w-11 justify-center">
              {weekdayName(w)}
            </Chip>
          ))}
        </div>
        <p className="text-xs text-ink-2">For example retinol on Monday, Wednesday and Friday only.</p>
      </div>
      <Button variant="danger" block icon={<Trash2 size={18} aria-hidden />} onClick={onRemove}>Remove step</Button>
    </div>
  );
}

/**
 * Edit the morning, night and bath & body routines: drag to reorder, tap a step to rename it, link a product,
 * set its type, active and days, or filter by a specific day (Mon–Sun) to toggle which steps run on that day.
 */
export function RoutineEditor({ open, onClose, routines, cfg, initialPeriod, initialDay = null, onSave }: {
  open: boolean;
  onClose: () => void;
  routines: Routines;
  cfg: SkincareConfig;
  initialPeriod: Period;
  initialDay?: number | null;
  onSave: (r: Routines) => void;
}) {
  const [draft, setDraft] = useState<Routines>(routines);
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [dayFilter, setDayFilter] = useState<number | null>(initialDay);
  const [editId, setEditId] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(routines);
      setPeriod(initialPeriod);
      setDayFilter(initialDay ?? null);
      setEditId(null);
    }
  }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps -- reset only when the sheet opens

  useEffect(() => {
    const scroller = topRef.current?.closest('.overflow-y-auto');
    if (scroller) scroller.scrollTop = 0;
  }, [editId, period, open]);

  const steps = (period === 'bath' ? (draft.bath ?? defaultBathSteps()) : draft[period]);
  const setSteps = (next: CustomStep[]) => setDraft(d => ({ ...d, [period]: next }));
  const editing = editId ? steps.find(s => s.id === editId) : undefined;

  const update = (s: CustomStep) => setSteps(steps.map(x => (x.id === s.id ? s : x)));
  const add = () => {
    const s: CustomStep = {
      id: newStepId(),
      title: '',
      kind: 'other',
      ...(dayFilter != null ? { days: [dayFilter] } : {}),
    };
    setSteps([...steps, s]);
    setEditId(s.id);
  };

  return (
    <Sheet
      open={open} onClose={onClose} title="Edit routine"
      footer={<Button block onClick={() => onSave(tidy(draft))}>Save routine</Button>}
    >
      <div ref={topRef} className="space-y-4">
        {editing ? (
          <StepForm
            step={editing}
            onChange={update}
            onRemove={() => { setSteps(steps.filter(x => x.id !== editing.id)); setEditId(null); }}
            onDone={() => {
              // A step left as "Other" gets its type guessed from its name and product.
              if (editing.kind === 'other') update({ ...editing, kind: guessKind(`${editing.title} ${editing.product ?? ''}`) });
              setEditId(null);
            }}
          />
        ) : (
          <>
            <Segmented
              label="Routine" value={period} onChange={setPeriod}
              options={[
                { value: 'am', label: <span className="inline-flex items-center gap-1.5"><Sun size={16} aria-hidden /> Morning</span> },
                { value: 'pm', label: <span className="inline-flex items-center gap-1.5"><Moon size={16} aria-hidden /> Night</span> },
                { value: 'bath', label: <span className="inline-flex items-center gap-1.5"><Droplets size={16} aria-hidden /> Bath & body</span> },
              ]}
            />

            {/* Day picker inside Edit Routine so the user can choose which day they want to edit */}
            <div role="group" aria-label="Editing day" className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-ink-2">
                <span>Day to edit</span>
                <span>{dayFilter == null ? 'Showing all days' : `Tick steps used on ${weekdayName(dayFilter, true)}`}</span>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <Chip selected={dayFilter === null} onClick={() => setDayFilter(null)} className="shrink-0">
                  All days
                </Chip>
                {WEEK.map(w => (
                  <Chip
                    key={w}
                    selected={dayFilter === w}
                    aria-label={`Edit ${weekdayName(w, true)}`}
                    onClick={() => setDayFilter(dayFilter === w ? null : w)}
                    className="min-w-10 shrink-0 justify-center px-2.5"
                  >
                    {weekdayName(w)}
                  </Chip>
                ))}
              </div>
            </div>

            {steps.length === 0 ? (
              <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-ink-2">No steps yet. Add one, or start from a suggestion below.</p>
            ) : (
              <SortableList
                as="ol"
                className="divide-y divide-line rounded-2xl"
                itemClassName={SORT_ITEM}
                items={steps}
                getId={s => s.id}
                getLabel={s => s.title}
                onReorder={ids => setSteps(ids.map(id => steps.find(s => s.id === id)!).filter(Boolean))}
                renderItem={(s, { handle, index }) => {
                  const onThisDay = dayFilter == null || runsOn(s, dayFilter);
                  return (
                    <div className={cn('flex min-h-14 items-center gap-1 pl-3 pr-1 transition-opacity', !onThisDay && 'opacity-50')}>
                      {dayFilter != null && (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={onThisDay}
                          aria-label={`Use ${s.title || 'step'} on ${weekdayName(dayFilter, true)}`}
                          onClick={() => update(toggleStepWeekday(s, dayFilter))}
                          className={cn(
                            'mr-1 flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors',
                            onThisDay ? 'border-accent bg-accent text-accent-ink' : 'border-ink-3/50 bg-surface text-transparent',
                          )}
                        >
                          <Check size={14} strokeWidth={2.5} />
                        </button>
                      )}
                      <button type="button" onClick={() => setEditId(s.id)} className="press flex min-w-0 flex-1 items-center gap-3 py-2 text-left" aria-label={`Edit ${s.title}`}>
                        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold" aria-hidden>{index + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-medium">{s.title || 'Untitled step'}</span>
                          {stepSummary(s) && <span className="block truncate text-xs text-ink-2">{stepSummary(s)}</span>}
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden />
                      </button>
                      {handle}
                    </div>
                  );
                }}
              />
            )}
            <Button variant="secondary" block icon={<Plus size={18} aria-hidden />} onClick={add}>
              {dayFilter == null ? 'Add step' : `Add step for ${weekdayName(dayFilter, true)}`}
            </Button>

            <RoutineTips routines={draft} cfg={cfg} limit={4} onApply={next => setDraft(next)} />

            <div className="space-y-2">
              <p className="text-sm font-medium">Start from a suggestion</p>
              <div className="flex flex-wrap gap-2">
                <Chip onClick={() => setSteps((defaultRoutines(cfg)[period] ?? defaultBathSteps()).map(s => ({ ...s, id: newStepId() })))}>Suggested {period === 'am' ? 'morning' : period === 'pm' ? 'night' : 'bath & body'}</Chip>
                {period === 'am' && <Chip onClick={() => setSteps(niacinamideMorning())}>Cleanser, toner, niacinamide</Chip>}
              </div>
              <p className="text-xs text-ink-2">Replaces the {period === 'am' ? 'morning' : period === 'pm' ? 'night' : 'bath & body'} steps above. Nothing is saved until you tap Save routine.</p>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
