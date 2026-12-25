import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { commit, useApp } from '@/app/state';
import { Button, DateInput, Field, Input, NumberInput, Select, Sheet } from '@/components/ui';
import { toast } from '@/components/toast';
import { isoDate } from '@/lib/dates';
import { newId } from '@/lib/ops';
import type { Chore } from '@/lib/types';
import { askConfirm } from '@/features/me/ui/Confirm';

const FREQ_PRESETS = [
  { days: 1, label: 'Daily' },
  { days: 2, label: 'Every 2 days' },
  { days: 3, label: 'Every 3 days' },
  { days: 7, label: 'Weekly' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 30, label: 'Monthly' },
  { days: 90, label: 'Every 3 months' },
];

/** Add or edit a shared household chore. Opened from the To-do page and from the Add button. */
export function ChoreForm({ chore, onClose }: { chore?: Chore; onClose: () => void }) {
  const { tables } = useApp();
  const [name, setName] = useState(chore?.name ?? '');
  const [area, setArea] = useState(chore?.area ?? '');
  const [freq, setFreq] = useState<number | undefined>(chore?.frequencyDays ?? 7);
  const [assignee, setAssignee] = useState(chore?.assigneeId ?? '');
  const [rotate, setRotate] = useState(chore?.rotate ?? false);
  const [nextDue, setNextDue] = useState(chore?.nextDue ?? isoDate());
  const [notes, setNotes] = useState(chore?.notes ?? '');
  const areas = useMemo(() => [...new Set(tables.chores.map((c) => c.area).filter(Boolean))] as string[], [tables.chores]);

  const save = () => {
    if (!name.trim() || !freq) return;
    const row = {
      id: chore?.id ?? newId(),
      name: name.trim(),
      area: area.trim(),
      frequencyDays: Math.max(1, Math.round(freq)),
      assigneeId: assignee,
      rotate: rotate && tables.members.length > 1,
      nextDue,
      notes: notes.trim(),
    };
    commit([{ t: 'upsert', table: 'chores', row }]);
    toast(chore ? 'Chore updated' : `Added ${row.name}`);
    onClose();
  };

  const remove = async () => {
    if (!chore || !(await askConfirm({ title: `Delete ${chore.name}?`, confirmLabel: 'Delete', danger: true }))) return;
    commit([{ t: 'upsert', table: 'chores', row: { id: chore.id, archived: true } }]);
    toast(`Deleted ${chore.name}`, () => commit([{ t: 'upsert', table: 'chores', row: { id: chore.id, archived: false } }]));
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={chore ? 'Edit chore' : 'New household chore'}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim() || !freq}>
          {chore ? 'Save' : 'Add chore'}
        </Button>
      }
    >
      <Field label="Chore">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Take out trash…" name="chore" autoComplete="off" />
      </Field>
      <Field label="Area">
        <Input list="rumah-areas" value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Kitchen" />
        <datalist id="rumah-areas">
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
      </Field>
      <Field label="How often">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {FREQ_PRESETS.map((p) => (
            <button
              key={p.days}
              type="button"
              onClick={() => setFreq(p.days)}
              aria-pressed={freq === p.days}
              className={`h-9 rounded-full px-3 text-[13px] font-medium ${freq === p.days ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink-2">Every</span>
          <NumberInput value={freq} onChange={setFreq} min={1} className="w-24" inputMode="numeric" aria-label="Days between" />
          <span className="text-sm text-ink-2">days</span>
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Assigned to">
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Anyone</option>
            {tables.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Next due">
          <DateInput value={nextDue} onChange={setNextDue} clearable={false} aria-label="Next due" />
        </Field>
      </div>
      {tables.members.length > 1 && (
        <label className="mb-3 flex items-center gap-3 rounded-xl bg-muted px-3 py-2.5">
          <input type="checkbox" checked={rotate} onChange={(e) => setRotate(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
          <span className="text-sm">Take turns: pass to the next person after each time</span>
        </label>
      )}
      <Field label="Notes">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
      </Field>
      {chore && (
        <Button variant="danger" size="sm" onClick={remove} className="mt-2">
          <Trash2 size={15} /> Delete chore
        </Button>
      )}
    </Sheet>
  );
}
