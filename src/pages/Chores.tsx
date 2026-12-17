import { useMemo, useState } from 'react';
import { ClipboardCheck, Plus, Trash2 } from 'lucide-react';
import { commit, useApp, useMembersMap } from '@/app/state';
import { HomeTabs, PageHeader } from '@/components/Layout';
import { ChoreRow } from '@/components/ChoreRow';
import { Avatar, Button, Card, Empty, Field, IconButton, Input, NumberInput, Segmented, Select, Sheet } from '@/components/ui';
import { toast } from '@/components/toast';
import { choreStatus, frequencyLabel, sortChores } from '@/lib/chores';
import { addDays, formatDate, isoDate } from '@/lib/dates';
import { newId } from '@/lib/ops';
import type { Chore } from '@/lib/types';

type View = 'due' | 'all' | 'history';

const FREQ_PRESETS = [
  { days: 1, label: 'Daily' },
  { days: 2, label: 'Every 2 days' },
  { days: 3, label: 'Every 3 days' },
  { days: 7, label: 'Weekly' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 30, label: 'Monthly' },
  { days: 90, label: 'Every 3 months' },
];

export function ChoresPage() {
  const { tables } = useApp();
  const members = useMembersMap();
  const [view, setView] = useState<View>('due');
  const [editing, setEditing] = useState<Chore | 'new' | null>(null);

  const chores = useMemo(() => sortChores(tables.chores.filter((c) => !c.archived)), [tables.chores]);
  const groups = useMemo(() => {
    const overdue: Chore[] = [];
    const today: Chore[] = [];
    const week: Chore[] = [];
    const later: Chore[] = [];
    for (const c of chores) {
      const { status, days } = choreStatus(c);
      if (status === 'overdue') overdue.push(c);
      else if (status === 'today') today.push(c);
      else if (days <= 7) week.push(c);
      else later.push(c);
    }
    return { overdue, today, week, later };
  }, [chores]);

  const log = useMemo(() => [...tables.choreLog].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60), [tables.choreLog]);
  const choreNames = useMemo(() => new Map(tables.chores.map((c) => [c.id, c.name])), [tables.chores]);

  // Who did how many chores in the last 30 days.
  const leaderboard = useMemo(() => {
    const since = addDays(new Date(), -30).toISOString();
    const counts = new Map<string, number>();
    for (const l of tables.choreLog) if (l.at >= since && l.memberId) counts.set(l.memberId, (counts.get(l.memberId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [tables.choreLog]);

  const section = (title: string, list: Chore[], tone?: string) =>
    list.length > 0 && (
      <section className="mb-5">
        <h2 className={`mb-2 px-1 text-xs font-semibold uppercase tracking-wider ${tone ?? 'text-ink-3'}`}>
          {title} · {list.length}
        </h2>
        <Card className="divide-y divide-line">
          {list.map((c) => (
            <ChoreRow key={c.id} chore={c} onOpen={() => setEditing(c)} />
          ))}
        </Card>
      </section>
    );

  return (
    <>
      <div className="pt-3">
        <HomeTabs />
      </div>
      <PageHeader
        title="Chores"
        subtitle={`${groups.overdue.length + groups.today.length} due today`}
        actions={
          <IconButton label="Add chore" onClick={() => setEditing('new')} className="bg-accent text-accent-ink hover:bg-accent">
            <Plus size={20} />
          </IconButton>
        }
      />
      <div className="mb-4">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'due', label: 'Upcoming' },
            { value: 'all', label: 'All' },
            { value: 'history', label: 'History' },
          ]}
        />
      </div>

      {chores.length === 0 && view !== 'history' && (
        <Card>
          <Empty
            icon={<ClipboardCheck size={28} />}
            title="No chores yet"
            body="Add recurring chores like taking out the trash or changing bedsheets."
            action={
              <Button variant="primary" onClick={() => setEditing('new')}>
                Add chore
              </Button>
            }
          />
        </Card>
      )}

      {view === 'due' && (
        <>
          {section('Overdue', groups.overdue, 'text-danger')}
          {section('Today', groups.today, 'text-accent')}
          {section('This week', groups.week)}
          {section('Later', groups.later)}
        </>
      )}

      {view === 'all' && chores.length > 0 && (
        <Card className="divide-y divide-line">
          {[...chores]
            .sort((a, b) => (a.area ?? '').localeCompare(b.area ?? '') || a.name.localeCompare(b.name))
            .map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setEditing(c)}
                className="flex w-full items-center gap-3 px-3.5 py-3 text-left hover:bg-muted/50"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium">{c.name}</p>
                  <p className="text-xs text-ink-3">
                    {[c.area, frequencyLabel(c.frequencyDays), c.lastDone ? `last done ${formatDate(c.lastDone)}` : 'never done']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {c.assigneeId && <Avatar member={members.get(c.assigneeId)} size={26} />}
              </button>
            ))}
        </Card>
      )}

      {view === 'history' && (
        <>
          {leaderboard.length > 0 && (
            <Card className="mb-4 p-4">
              <p className="mb-3 text-sm font-medium text-ink-2">Last 30 days</p>
              <div className="space-y-2.5">
                {leaderboard.map(([id, n]) => {
                  const max = leaderboard[0]![1];
                  return (
                    <div key={id} className="flex items-center gap-3">
                      <Avatar member={members.get(id)} size={28} />
                      <div className="flex-1">
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${(n / max) * 100}%` }} />
                        </div>
                      </div>
                      <span className="w-16 text-right text-sm font-medium">{n} done</span>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          <Card className="divide-y divide-line">
            {log.length === 0 && <p className="px-4 py-4 text-sm text-ink-3">Nothing logged yet.</p>}
            {log.map((l) => (
              <div key={l.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <Avatar member={members.get(l.memberId ?? '')} size={26} />
                <p className="min-w-0 flex-1 truncate text-sm">
                  <span className="font-medium">{members.get(l.memberId ?? '')?.name ?? 'Someone'}</span>{' '}
                  <span className="text-ink-2">{choreNames.get(l.choreId) ?? 'a chore'}</span>
                </p>
                <span className="text-xs text-ink-3">{formatDate(l.at)}</span>
              </div>
            ))}
          </Card>
        </>
      )}

      {editing && <ChoreForm chore={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ChoreForm({ chore, onClose }: { chore?: Chore; onClose: () => void }) {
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

  const remove = () => {
    if (!chore || !confirm(`Delete "${chore.name}"?`)) return;
    commit([{ t: 'upsert', table: 'chores', row: { id: chore.id, archived: true } }]);
    toast(`Deleted ${chore.name}`, () => commit([{ t: 'upsert', table: 'chores', row: { id: chore.id, archived: false } }]));
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={chore ? 'Edit chore' : 'New chore'}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!name.trim() || !freq}>
          {chore ? 'Save' : 'Add chore'}
        </Button>
      }
    >
      <Field label="Chore">
        <Input autoFocus={!chore} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Take out trash" />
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
              className={`h-8 rounded-full px-3 text-[13px] font-medium ${freq === p.days ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink-2">Every</span>
          <NumberInput value={freq} onChange={setFreq} min={1} className="w-24" />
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
          <Input type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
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
