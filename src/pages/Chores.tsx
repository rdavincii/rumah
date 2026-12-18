import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ClipboardCheck, Home as HomeIcon, Plus, Trash2, User } from 'lucide-react';
import { commit, useApp, useMe, useMembersMap } from '@/app/state';
import { HomeTabs, PageHeader } from '@/components/Layout';
import { ChoreRow } from '@/components/ChoreRow';
import { Avatar, Button, Card, Chip, DateInput, Empty, Field, IconButton, Input, NumberInput, Segmented, Select, Sheet } from '@/components/ui';
import { toast } from '@/components/toast';
import { choreStatus, frequencyLabel, sortChores } from '@/lib/chores';
import { addDays, formatDate, isoDate } from '@/lib/dates';
import { newId } from '@/lib/ops';
import type { Chore } from '@/lib/types';
import { useSettings } from '@/lib/me/data';
import { addDays as addLocalDays, relativeDay } from '@/lib/me/dates';
import type { Plan } from '@/lib/me/db';
import { ConfirmHost } from '@/features/me/ui/Confirm';
import '@/features/me/me.css';
import { PlanRow } from '@/features/me/planner/PlanRow';
import { PlanForm } from '@/features/me/planner/PlanForm';
import { QuickAdd } from '@/features/me/planner/QuickAdd';
import { usePlans } from '@/features/me/planner/planData';
import { applyOrder, useListOrder } from '@/lib/order';
import { SortToggle } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';

type View = 'today' | 'due' | 'all' | 'history';
type Show = 'everything' | 'household' | 'mine';

const FREQ_PRESETS = [
  { days: 1, label: 'Daily' },
  { days: 2, label: 'Every 2 days' },
  { days: 3, label: 'Every 3 days' },
  { days: 7, label: 'Weekly' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 30, label: 'Monthly' },
  { days: 90, label: 'Every 3 months' },
];

/**
 * One To-do list: the household's shared chores plus the current member's personal to-dos
 * (tasks, appointments, events, goals, deadlines, notes and reminders).
 */
export function ChoresPage() {
  const { tables } = useApp();
  const me = useMe();
  const members = useMembersMap();
  const { today, dateFormat } = useSettings();
  const plans = usePlans();
  const [view, setView] = useState<View>('today');
  const [show, setShow] = useState<Show>('everything');
  const [editing, setEditing] = useState<Chore | 'new' | null>(null);
  const [adding, setAdding] = useState<'menu' | 'plan' | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [sorting, setSorting] = useState(false);
  // Manual order is per device (chores have no sort field in the sheet); it applies within each due group.
  const choreOrder = useListOrder('chores');
  const planOrder = useListOrder(`plans.${me?.id ?? ''}`);

  const showChores = show !== 'mine';
  const showPlans = show !== 'household' && !!me;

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

  const planGroups = useMemo(() => {
    const weekEnd = addLocalDays(today, 7);
    const open = plans.all.filter((p) => p.status === 'open');
    return {
      overdue: open.filter((p) => p.plan_date < today),
      today: plans.on(today),
      week: open.filter((p) => p.plan_date > today && p.plan_date <= weekEnd),
      later: open.filter((p) => p.plan_date > weekEnd),
      open,
      done: plans.all
        .filter((p) => p.status === 'done')
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
        .slice(0, 40),
    };
  }, [plans, today]);

  const log = useMemo(() => [...tables.choreLog].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60), [tables.choreLog]);
  const choreNames = useMemo(() => new Map(tables.chores.map((c) => [c.id, c.name])), [tables.chores]);

  // Who did how many chores in the last 30 days.
  const leaderboard = useMemo(() => {
    const since = addDays(new Date(), -30).toISOString();
    const counts = new Map<string, number>();
    for (const l of tables.choreLog) if (l.at >= since && l.memberId) counts.set(l.memberId, (counts.get(l.memberId) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [tables.choreLog]);

  const dueToday =
    groups.overdue.length + groups.today.length +
    (me ? planGroups.overdue.length + planGroups.today.filter((p) => p.status === 'open').length : 0);

  /** A titled list mixing chore rows and personal to-do rows. */
  const section = (title: string, list: Chore[], planList: Plan[], tone?: string, planDates = false) => {
    const cs = showChores ? applyOrder(list, choreOrder.order, (c) => c.id) : [];
    const ps = showPlans ? applyOrder(planList, planOrder.order, (p) => p.id) : [];
    if (cs.length + ps.length === 0) return null;
    return (
      <section className="mb-5">
        <h2 className={`mb-2 px-1 text-xs font-semibold uppercase tracking-wider ${tone ?? 'text-ink-3'}`}>
          {title} · {cs.length + ps.length}
        </h2>
        <Card>
          <ul className="divide-y divide-line">
            {cs.map((c) => (
              <li key={c.id}>
                <ChoreRow chore={c} onOpen={() => setEditing(c)} />
              </li>
            ))}
            {ps.map((p) => (
              <PlanRow key={p.id} plan={p} flat showDate={planDates} />
            ))}
          </ul>
        </Card>
      </section>
    );
  };

  const nothingHere = (title: string, body: string) => (
    <Card className="mb-5">
      <Empty
        icon={<ClipboardCheck size={28} />}
        title={title}
        body={body}
        action={
          <Button variant="primary" onClick={() => setAdding('menu')}>
            <Plus size={16} /> Add
          </Button>
        }
      />
    </Card>
  );

  const todayCount =
    (showChores ? groups.overdue.length + groups.today.length : 0) +
    (showPlans ? planGroups.overdue.length + planGroups.today.length : 0);
  const dueCount =
    todayCount +
    (showChores ? groups.week.length + groups.later.length : 0) +
    (showPlans ? planGroups.week.length + planGroups.later.length : 0);

  return (
    <>
      <div className="pt-3">
        <HomeTabs />
      </div>
      <PageHeader
        title="To-do"
        subtitle={dueToday === 0 ? 'Nothing due today' : `${dueToday} due today`}
        actions={
          <>
            {view !== 'history' && <SortToggle on={sorting} onChange={setSorting} />}
            <IconButton label="Add to-do" onClick={() => setAdding('menu')} className="bg-accent text-accent-ink hover:bg-accent">
              <Plus size={20} />
            </IconButton>
          </>
        }
      />
      {sorting && view !== 'history' ? (
        <div className="space-y-5">
          <p className="px-1 text-sm text-ink-3">Drag the handles to set your own order. Due dates still group the list; this order is used inside each group and saved on this device.</p>
          {showChores && chores.length > 0 && (
            <SortBlock
              title="Household chores"
              items={applyOrder([...chores].sort((a, b) => (a.area ?? '').localeCompare(b.area ?? '') || a.name.localeCompare(b.name)), choreOrder.order, (c) => c.id)}
              getId={(c) => c.id}
              getLabel={(c) => c.name}
              subtitle={(c) => [c.area, frequencyLabel(c.frequencyDays)].filter(Boolean).join(' · ')}
              onReorder={(ids) => choreOrder.save(ids, chores.map((c) => c.id))}
            />
          )}
          {showPlans && planGroups.open.length > 0 && (
            <SortBlock
              title="My to-dos"
              items={applyOrder(planGroups.open, planOrder.order, (p) => p.id)}
              getId={(p) => p.id}
              getLabel={(p) => p.title}
              subtitle={(p) => relativeDay(p.plan_date, today, dateFormat)}
              onReorder={(ids) => planOrder.save(ids, planGroups.open.map((p) => p.id))}
            />
          )}
        </div>
      ) : (
      <>
      <div className="mb-3">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'due', label: 'Upcoming' },
            { value: 'all', label: 'All' },
            { value: 'history', label: 'History' },
          ]}
        />
      </div>
      {me && view !== 'history' && (
        <div className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4">
          <Chip active={show === 'everything'} onClick={() => setShow('everything')}>Everything</Chip>
          <Chip active={show === 'household'} onClick={() => setShow('household')}>
            <HomeIcon size={13} /> Household
          </Chip>
          <Chip active={show === 'mine'} onClick={() => setShow('mine')}>
            <User size={13} /> Just mine
          </Chip>
        </div>
      )}

      {showPlans && (view === 'today' || view === 'due') && (
        <div className="mb-5">
          <QuickAdd defaultDate={today} placeholder="Add a to-do, e.g. “call mum tomorrow 5pm”" />
        </div>
      )}

      {view === 'today' && (
        <>
          {todayCount === 0 && nothingHere('All clear for today', 'Nothing is due today. Add a chore for the household or a to-do just for you.')}
          {section('Overdue', groups.overdue, planGroups.overdue, 'text-danger', true)}
          {section('Today', groups.today, planGroups.today, 'text-accent')}
          {todayCount > 0 && (groups.week.length > 0 || planGroups.week.length > 0) && (
            <button type="button" onClick={() => setView('due')} className="mb-5 px-1 text-sm font-medium text-accent">
              See what is coming up this week
            </button>
          )}
        </>
      )}

      {view === 'due' && (
        <>
          {dueCount === 0 && nothingHere('Nothing coming up', 'Add recurring chores like taking out the trash, or a personal to-do.')}
          {section('Overdue', groups.overdue, planGroups.overdue, 'text-danger', true)}
          {section('Today', groups.today, planGroups.today, 'text-accent')}
          {section('This week', groups.week, planGroups.week, undefined, true)}
          {section('Later', groups.later, planGroups.later, undefined, true)}
        </>
      )}

      {view === 'all' && (
        <>
          {showChores && (
            <ListBlock title={`Household chores · ${chores.length}`}>
              {chores.length === 0 ? (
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
              ) : (
                <div className="divide-y divide-line">
                  {applyOrder(
                    [...chores].sort((a, b) => (a.area ?? '').localeCompare(b.area ?? '') || a.name.localeCompare(b.name)),
                    choreOrder.order,
                    (c) => c.id,
                  ).map((c) => (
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
                </div>
              )}
            </ListBlock>
          )}
          {showPlans && (
            <ListBlock title={`My to-dos · ${planGroups.open.length} open`}>
              {planGroups.open.length === 0 ? (
                <p className="px-4 py-4 text-sm text-ink-3">No open to-dos. Only you can see your personal to-dos.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {applyOrder(planGroups.open, planOrder.order, (p) => p.id).map((p) => (
                    <PlanRow key={p.id} plan={p} flat showDate />
                  ))}
                </ul>
              )}
            </ListBlock>
          )}
          {showPlans && planGroups.done.length > 0 && (
            <section className="mb-5">
              <button
                type="button"
                aria-expanded={showDone}
                onClick={() => setShowDone((s) => !s)}
                className="flex min-h-11 items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-3"
              >
                <ChevronDown size={16} className={showDone ? '' : '-rotate-90'} aria-hidden /> Completed · {planGroups.done.length}
              </button>
              {showDone && (
                <Card>
                  <ul className="divide-y divide-line">
                    {planGroups.done.map((p) => (
                      <PlanRow key={p.id} plan={p} flat showDate />
                    ))}
                  </ul>
                </Card>
              )}
            </section>
          )}
        </>
      )}

      {view === 'history' && (
        <>
          {leaderboard.length > 0 && (
            <Card className="mb-4 p-4">
              <p className="mb-3 text-sm font-medium text-ink-2">Chores in the last 30 days</p>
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
          <ListBlock title="Household chores done">
            <div className="divide-y divide-line">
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
            </div>
          </ListBlock>
          {me && planGroups.done.length > 0 && (
            <ListBlock title="My to-dos done">
              <div className="divide-y divide-line">
                {planGroups.done.slice(0, 20).map((p) => (
                  <div key={p.id} className="flex items-center gap-3 px-3.5 py-2.5">
                    <p className="min-w-0 flex-1 truncate text-sm">{p.title}</p>
                    <span className="text-xs text-ink-3">
                      {p.completed_at ? formatDate(p.completed_at) : relativeDay(p.plan_date, today, dateFormat)}
                    </span>
                  </div>
                ))}
              </div>
            </ListBlock>
          )}
        </>
      )}
      </>
      )}

      {adding === 'menu' && (
        <Sheet open onClose={() => setAdding(null)} title="Add to the list">
          <div className="space-y-2 pb-2">
            <AddChoice
              icon={<HomeIcon size={20} />}
              title="Household chore"
              body="Shared with everyone. Repeats, and can take turns between people."
              onClick={() => {
                setAdding(null);
                setEditing('new');
              }}
            />
            {me && (
              <AddChoice
                icon={<User size={20} />}
                title="Personal to-do"
                body={`Just for ${me.name}: tasks, appointments, events, goals, deadlines and reminders.`}
                onClick={() => setAdding('plan')}
              />
            )}
          </div>
        </Sheet>
      )}
      {adding === 'plan' && <PlanForm open onClose={() => setAdding(null)} defaultDate={today} />}
      {editing && <ChoreForm chore={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      <ConfirmHost />
    </>
  );
}

function SortBlock<T>({ title, items, getId, getLabel, subtitle, onReorder }: { title: string; items: T[]; getId: (t: T) => string; getLabel: (t: T) => string; subtitle: (t: T) => string; onReorder: (ids: string[]) => void }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-3">{title}</h2>
      <Card className="bg-muted/40">
        <SortableList
          className="divide-y divide-line"
          itemClassName={SORT_ITEM}
          items={items}
          getId={getId}
          getLabel={getLabel}
          onReorder={onReorder}
          renderItem={(t, { handle }) => <SortRow title={getLabel(t)} subtitle={subtitle(t) || undefined} handle={handle} />}
        />
      </Card>
    </section>
  );
}

function ListBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-ink-3">{title}</h2>
      <Card>{children}</Card>
    </section>
  );
}

function AddChoice({ icon, title, body, onClick }: { icon: ReactNode; title: string; body: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-2xl border border-line px-4 py-3.5 text-left hover:bg-muted active:scale-[0.99]"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-sm text-ink-2">{body}</span>
      </span>
    </button>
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
