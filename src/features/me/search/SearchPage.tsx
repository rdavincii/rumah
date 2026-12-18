import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Card, EmptyState } from '@/features/me/ui/Card';
import { Chip, DateField, Select, TextInput } from '@/features/me/ui/Field';
import { useSettings } from '@/lib/me/data';
import { useRows } from '@/lib/me/data';
import { formatDate, type LocalDate } from '@/lib/me/dates';
import { gratitudeLines, journalSnippet, matches } from '@/features/me/journal/journalData';
import { GratitudeSheet } from '@/features/me/journal/GratitudeSheet';
import { JournalEditor } from '@/features/me/journal/JournalEditor';
import { CheckinSheet } from '@/features/me/journal/CheckinSheet';
import { PlanRow } from '@/features/me/planner/PlanRow';
import type { JournalEntry } from '@/lib/me/db';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Icon } from '@/features/me/ui/Icon';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useJournalOpen } from '@/features/me/journal/JournalLock';

type Kind = 'habits' | 'plans' | 'journal' | 'gratitude' | 'checkins';
const PRIVATE_KINDS: Kind[] = ['journal', 'gratitude', 'checkins'];
const KIND_LABEL: Record<Kind, string> = { habits: 'Habits', plans: 'To-dos', journal: 'Journal', gratitude: 'Gratitude', checkins: 'Check-ins' };

export default function SearchPage() {
  const { dateFormat } = useSettings();
  const unlocked = useJournalOpen();
  const habits = useRows('habits');
  const plans = useRows('plans'), journal = useRows('journal_entries'), gratitude = useRows('gratitude_entries'), checkins = useRows('daily_checkins');
  const [q, setQ] = useState('');
  const [kinds, setKinds] = useState<Kind[]>(['habits', 'plans', 'journal', 'gratitude', 'checkins']);
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [open, setOpen] = useState<{ type: 'gratitude' | 'checkin'; date: LocalDate } | { type: 'journal'; entry: JournalEntry } | null>(null);

  const categories = useMemo(() => [...new Set(plans.map(p => p.category).filter((c): c is string => !!c))].sort(), [plans]);
  const inRange = (d: LocalDate) => (!from || d >= from) && (!to || d <= to);
  const active = q.trim() !== '' || category !== '' || from !== '' || to !== '';
  const can = (k: Kind) => kinds.includes(k) && (unlocked || !PRIVATE_KINDS.includes(k));
  const toggle = (k: Kind) => setKinds(s => s.includes(k) ? s.filter(x => x !== k) : [...s, k]);

  const res = useMemo(() => {
    if (!active) return null;
    return {
      habits: can('habits') && !category && !from && !to ? habits.filter(h => matches([h.name, h.description, h.category], q)).slice(0, 50) : [],
      plans: can('plans') ? plans.filter(p => inRange(p.plan_date) && (!category || p.category === category) && matches([p.title, p.notes, p.category], q)).sort((a, b) => b.plan_date.localeCompare(a.plan_date)).slice(0, 50) : [],
      journal: can('journal') && !category ? journal.filter(e => inRange(e.local_date) && matches([e.title, e.body], q)).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
      gratitude: can('gratitude') && !category ? gratitude.filter(g => inRange(g.local_date) && matches(gratitudeLines(g).map(l => l.text), q) && gratitudeLines(g).length > 0).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
      checkins: can('checkins') && !category ? checkins.filter(c => inRange(c.local_date) && matches([c.morning_priority, c.morning_meaningful, c.morning_remember, c.evening_went_well, c.evening_improve, c.evening_tomorrow], q)).sort((a, b) => b.local_date.localeCompare(a.local_date)).slice(0, 50) : [],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, kinds, unlocked, habits, plans, journal, gratitude, checkins, q, category, from, to]);
  const total = res ? res.habits.length + res.plans.length + res.journal.length + res.gratitude.length + res.checkins.length : 0;
  const date = (d: LocalDate) => formatDate(d, dateFormat, { year: true });

  return (
    <div className="space-y-5">
      <MeHeader title="Search" />
      <TextInput aria-label="Search" type="search" enterKeyHint="search" autoComplete="off" placeholder={unlocked ? 'Search habits, to-dos and your journal…' : 'Search habits and to-dos…'} value={q} onChange={e => setQ(e.target.value)} />
      <div className="flex gap-2 flex-wrap" role="group" aria-label="What to search">
        {(Object.keys(KIND_LABEL) as Kind[]).filter(k => unlocked || !PRIVATE_KINDS.includes(k)).map(k => <Chip key={k} selected={kinds.includes(k)} onClick={() => toggle(k)}>{KIND_LABEL[k]}</Chip>)}
      </div>
      {!unlocked && <p className="flex items-center gap-1.5 px-1 text-xs text-ink-2"><Lock size={12} aria-hidden /> Your journal is locked, so it isn't searched. <Link to="/me/journal" className="text-accent font-medium">Unlock it</Link></p>}
      <div className="grid grid-cols-2 gap-3">
        <DateField label="From" value={from} onChange={setFrom} max={to || undefined} placeholder="Any date" />
        <DateField label="To" value={to} onChange={setTo} min={from || undefined} placeholder="Any date" />
      </div>
      {categories.length > 0 && (
        <Select label="Plan category (limits results to plans)" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">Any</option>{categories.map(c => <option key={c}>{c}</option>)}</Select>
      )}

      {!res ? <p className="text-sm text-ink-2 px-1">Type something or choose a date range.</p>
        : total === 0 ? <Card><EmptyState icon={<Search size={22} />} title="No matches">Try fewer words or a wider date range.</EmptyState></Card>
        : (
          <div className="space-y-5">
            <p className="text-sm text-ink-2 px-1" role="status">{total} result{total === 1 ? '' : 's'}{total >= 50 ? ' (showing up to 50 per type)' : ''}</p>
            {res.habits.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-ink-2 uppercase tracking-wide px-1">Habits</h2>
              <ul className="space-y-2">{res.habits.map(h => <li key={h.id}><Link to={`/me/habits/${h.id}`} className="press block"><Card className="p-3 flex items-center gap-3"><span className="size-9 rounded-xl grid place-items-center bg-accent-soft text-accent shrink-0" style={h.color ? { color: h.color } : undefined}><Icon name={h.icon} size={18} /></span><span className="min-w-0 flex-1"><span className="block font-medium truncate">{h.name}</span>{h.archived_at && <span className="block text-xs text-ink-2">Archived</span>}</span></Card></Link></li>)}</ul></section>}
            {res.plans.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-ink-2 uppercase tracking-wide px-1">To-dos</h2>
              <ul className="space-y-2">{res.plans.map(p => <PlanRow key={p.id} plan={p} showDate />)}</ul></section>}
            {res.journal.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-ink-2 uppercase tracking-wide px-1">Journal</h2>
              {res.journal.map(e => <button key={e.id} className="press w-full text-left" onClick={() => setOpen({ type: 'journal', entry: e })}><Card className="p-4"><p className="font-medium">{e.title || 'Untitled'}</p><p className="text-xs text-ink-2">{date(e.local_date)}</p><p className="text-sm text-ink-2 mt-1 line-clamp-2">{journalSnippet(e)}</p></Card></button>)}</section>}
            {res.gratitude.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-ink-2 uppercase tracking-wide px-1">Gratitude</h2>
              {res.gratitude.map(g => <button key={g.id} className="press w-full text-left" onClick={() => setOpen({ type: 'gratitude', date: g.local_date })}><Card className="p-4"><p className="text-xs text-ink-2">{date(g.local_date)}</p><p className="text-sm mt-1 line-clamp-2">{gratitudeLines(g).map(l => l.text).join(' · ')}</p></Card></button>)}</section>}
            {res.checkins.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-ink-2 uppercase tracking-wide px-1">Check-ins</h2>
              {res.checkins.map(c => <button key={c.id} className="press w-full text-left" onClick={() => setOpen({ type: 'checkin', date: c.local_date })}><Card className="p-4"><p className="text-xs text-ink-2">{date(c.local_date)}</p><p className="text-sm mt-1 line-clamp-2">{[c.morning_priority, c.evening_went_well, c.evening_improve].filter(Boolean).join(' · ')}</p></Card></button>)}</section>}
          </div>
        )}

      {unlocked && open?.type === 'gratitude' && <GratitudeSheet open onClose={() => setOpen(null)} date={open.date} />}
      {unlocked && open?.type === 'journal' && <JournalEditor open onClose={() => setOpen(null)} entry={open.entry} />}
      {unlocked && open?.type === 'checkin' && <CheckinSheet open onClose={() => setOpen(null)} date={open.date} mode="evening" />}
    </div>
  );
}
