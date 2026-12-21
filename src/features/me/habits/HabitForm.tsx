import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { Sheet } from '@/features/me/ui/Sheet';
import { Button } from '@/features/me/ui/Button';
import { Chip, Field, Segmented, TextArea, TextInput, TimeField, Toggle } from '@/features/me/ui/Field';
import { HABIT_ICON_NAMES, Icon } from '@/features/me/ui/Icon';
import { cn } from '@/features/me/ui/cn';
import { selectOnFocusProps } from '@/lib/decimal';
import { createHabit, updateHabit, validateHabit, type HabitInput } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { useApp } from '@/app/state';
import { toast } from '@/lib/me/toast';
import { weekdayLabelsLong } from '@/lib/me/calendar';
import type { FrequencyType, Habit, HabitCategory } from '@/lib/me/db';

export const CATEGORIES: { value: HabitCategory; label: string }[] = [
  { value: 'health', label: 'Health' }, { value: 'fitness', label: 'Fitness' }, { value: 'learning', label: 'Learning' },
  { value: 'productivity', label: 'Productivity' }, { value: 'personal', label: 'Personal growth' }, { value: 'mindfulness', label: 'Mindfulness' },
  { value: 'finance', label: 'Finance' }, { value: 'relationships', label: 'Relationships' }, { value: 'custom', label: 'Custom' },
];
export const categoryLabel = (c: string) => CATEGORIES.find(x => x.value === c)?.label ?? 'Custom';

/** Soft colours that keep text readable on both themes (used only as accents; meaning is never colour-only). */
const COLORS = ['#4a6b54', '#5b7fa6', '#8a6bb0', '#b0704a', '#a6556a', '#9a8a3a', '#4a8a8a'];

export function HabitForm({ open, onClose, habit, initial, onSaved }: {
  open: boolean; onClose: () => void; habit?: Habit | null; initial?: Partial<HabitInput>; onSaved?: (id: string) => void;
}) {
  const { ctx, weekStart } = useSettings();
  const labels = weekdayLabelsLong(weekStart);
  const order = Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7);

  const [name, setName] = useState(habit?.name ?? initial?.name ?? '');
  const [description, setDescription] = useState(habit?.description ?? initial?.description ?? '');
  const [category, setCategory] = useState<HabitCategory>(habit?.category ?? initial?.category ?? 'custom');
  const [icon, setIcon] = useState(habit?.icon ?? initial?.icon ?? 'sparkles');
  const [color, setColor] = useState<string | null>(habit?.color ?? initial?.color ?? null);
  const [freq, setFreq] = useState<FrequencyType>(habit?.frequency_type ?? initial?.frequency_type ?? 'daily');
  const [weekdays, setWeekdays] = useState<number[]>(habit?.weekdays ?? initial?.weekdays ?? [1, 2, 3, 4, 5]);
  const [weekly, setWeekly] = useState<number>(habit?.weekly_target ?? initial?.weekly_target ?? 3);
  const [hasTarget, setHasTarget] = useState((habit?.target_value ?? initial?.target_value) != null);
  const [target, setTarget] = useState<string>(String(habit?.target_value ?? initial?.target_value ?? ''));
  const [unit, setUnit] = useState(habit?.target_unit ?? initial?.target_unit ?? '');
  const [reminder, setReminder] = useState(habit?.reminder_time?.slice(0, 5) ?? '');
  const [itemId, setItemId] = useState<string>(habit?.item_id ?? initial?.item_id ?? '');
  const [error, setError] = useState<string | null>(null);
  const { tables } = useApp();
  const invItems = tables.items.filter(i => !i.archived).sort((a, b) => a.name.localeCompare(b.name));

  function save() {
    const input: HabitInput = {
      name, description, category, icon, color, frequency_type: freq,
      weekdays: freq === 'weekdays' ? weekdays : [], weekly_target: freq === 'weekly_target' ? weekly : null,
      target_value: hasTarget && target.trim() ? Number(target.replace(',', '.')) : null,
      target_unit: hasTarget ? unit : null, reminder_time: reminder || null,
      item_id: itemId || null,
    };
    if (hasTarget && target.trim() && !Number.isFinite(input.target_value)) { setError('The target must be a number.'); return; }
    const problem = validateHabit(input);
    if (problem) { setError(problem); return; }
    if (habit) { updateHabit(ctx, habit.id, input); toast('Habit updated', { kind: 'success' }); onSaved?.(habit.id); }
    else { const h = createHabit(ctx, input); toast('Habit added', { kind: 'success' }); onSaved?.(h.id); }
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={habit ? 'Edit habit' : 'New habit'} wide
      footer={<div className="flex gap-3"><Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" onClick={save}>{habit ? 'Save changes' : 'Add habit'}</Button></div>}>
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); save(); }}>
        <TextInput label="Name" value={name} onChange={e => { setName(e.target.value); setError(null); }} maxLength={80} autoComplete="off" placeholder="e.g. Read for 10 minutes…" />
        <TextArea label="Why it matters (optional)" value={description ?? ''} onChange={e => setDescription(e.target.value)} rows={2} maxLength={500} />

        <Field label="Category">
          <div className="flex flex-wrap gap-2">{CATEGORIES.map(c => <Chip key={c.value} selected={category === c.value} onClick={() => setCategory(c.value)}>{c.label}</Chip>)}</div>
        </Field>

        <Field label="Icon">
          <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5" role="radiogroup" aria-label="Icon">
            {HABIT_ICON_NAMES.map(n => (
              <button key={n} type="button" role="radio" aria-checked={icon === n} aria-label={n.replace(/-/g, ' ')} onClick={() => setIcon(n)}
                className={cn('press aspect-square rounded-xl grid place-items-center', icon === n ? 'bg-accent text-accent-ink' : 'bg-muted text-ink hover:bg-line')}>
                <Icon name={n} size={20} />
              </button>
            ))}
          </div>
        </Field>

        <Field label="Colour (optional)">
          <div className="flex flex-wrap gap-2 items-center" role="radiogroup" aria-label="Colour">
            <button type="button" role="radio" aria-checked={color === null} onClick={() => setColor(null)}
              className={cn('press min-h-9 px-3 rounded-full text-[13px] font-medium', color === null ? 'bg-accent-soft text-accent' : 'bg-muted text-ink-2')}>Default</button>
            {COLORS.map(c => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}`} onClick={() => setColor(c)}
                className={cn('press size-9 rounded-full border-2', color === c ? 'border-ink' : 'border-transparent')} style={{ backgroundColor: c }} />
            ))}
          </div>
        </Field>

        <Field label="How often?">
          <Segmented label="Frequency" value={freq} onChange={setFreq} options={[
            { value: 'daily', label: 'Every day' }, { value: 'weekdays', label: 'Chosen days' }, { value: 'weekly_target', label: 'Weekly goal' },
          ]} />
          {freq === 'weekdays' && (
            <div className="flex flex-wrap gap-2 mt-3">
              {order.map((d, i) => (
                <Chip key={d} selected={weekdays.includes(d)} aria-label={labels[i]} onClick={() => setWeekdays(w => w.includes(d) ? w.filter(x => x !== d) : [...w, d])}>{labels[i]}</Chip>
              ))}
            </div>
          )}
          {freq === 'weekly_target' && (
            <div className="mt-3 flex items-center gap-3">
              <Button variant="secondary" size="sm" aria-label="Fewer times" onClick={() => setWeekly(w => Math.max(1, w - 1))}><Minus size={16} /></Button>
              <span className="tracking-tight text-lg w-28 text-center tabular-nums" aria-live="polite">{weekly} {weekly === 1 ? 'time' : 'times'} / week</span>
              <Button variant="secondary" size="sm" aria-label="More times" onClick={() => setWeekly(w => Math.min(7, w + 1))}><Plus size={16} /></Button>
            </div>
          )}
          <p className="text-xs text-ink-2 mt-2">
            {freq === 'daily' && 'Counts every day.'}
            {freq === 'weekdays' && 'Other days are skipped without breaking your streak.'}
            {freq === 'weekly_target' && 'Do it on any days you like. Your streak counts weeks where you reach the goal.'}
          </p>
        </Field>

        <div className="space-y-3">
          <Toggle checked={hasTarget} onChange={setHasTarget} label="Track a number" description="For example 20 pages or 2 litres." />
          {hasTarget && (
            <div className="grid grid-cols-2 gap-3">
              <TextInput label="Daily target" inputMode="decimal" {...selectOnFocusProps} value={target} onChange={e => setTarget(e.target.value)} autoComplete="off" placeholder="20" />
              <TextInput label="Unit" value={unit ?? ''} onChange={e => setUnit(e.target.value)} maxLength={20} autoComplete="off" placeholder="pages" />
            </div>
          )}
        </div>

        <Field label="Link inventory item (optional)" hint="Ticking this habit automatically deducts 1 use from stock (and logs to Food if enabled).">
          <select
            aria-label="Link inventory item"
            value={itemId}
            onChange={e => setItemId(e.target.value)}
            className="h-11 w-full rounded-xl bg-muted px-3 text-base text-ink outline-none"
          >
            <option value="">None</option>
            {invItems.map(i => (
              <option key={i.id} value={i.id}>
                {i.name}{i.brand ? ` (${i.brand})` : ''}
              </option>
            ))}
          </select>
        </Field>

        <TimeField label="Reminder time (optional)" value={reminder} onChange={setReminder} clearable placeholder="No reminder"
          hint="Used for in-app reminders while Rumah is open. Turn reminders on in Me settings." />
        {error && <p role="alert" className="text-sm text-danger bg-danger-soft rounded-xl px-3 py-2">{error}</p>}
      </form>
    </Sheet>
  );
}
