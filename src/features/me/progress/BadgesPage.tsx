import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpDown, Check, Move, Quote } from 'lucide-react';
import { Card, EmptyState, Section } from '@/features/me/ui/Card';
import { Icon } from '@/features/me/ui/Icon';
import { cn } from '@/features/me/ui/cn';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { SortableGrid } from '@/components/SortableGrid';
import { useMemberId, useRows, useSettings } from '@/lib/me/data';
import { formatDate } from '@/lib/me/dates';
import { quoteFor } from '@/lib/me/quotes';
import { ACHIEVEMENTS } from '@/lib/me/xp';
import { BADGE_SORT_KEY, parseBadgeSort, sortByMode, type BadgeSort } from '@/lib/me/badgeSort';
import { readStored, useListOrder, writeStored } from '@/lib/order';
import { Garden, doneDays } from '@/features/me/habits/Garden';
import { useHabitData } from '@/features/me/habits/habitData';
import { TodayGame } from '@/features/me/today/TodayGame';

type Achievement = (typeof ACHIEVEMENTS)[number];

/** Level, daily quests, badges and the habit garden in one place. */
export default function BadgesPage() {
  const { today, dateFormat, gamification } = useSettings();
  const memberId = useMemberId();
  const earned = useRows('achievements');
  const data = useHabitData();
  const earnedOn = new Map(earned.map(a => [a.key, a.earned_on]));

  const [mode, setModeState] = useState<BadgeSort>(() => readStored(BADGE_SORT_KEY, parseBadgeSort));
  const setMode = (m: BadgeSort) => {
    setModeState(m);
    writeStored(BADGE_SORT_KEY, m);
  };
  const [sorting, setSorting] = useState(false);
  const badgeOrder = useListOrder(`badges.${memberId}`);
  const gardenOrder = useListOrder(`garden.${memberId}`);

  const badges = sortByMode(ACHIEVEMENTS, mode, {
    getId: a => a.key,
    getName: a => a.title,
    rank: a => (earnedOn.has(a.key) ? 0 : 1),
    order: badgeOrder.order,
  });
  const plants = sortByMode(data.active, mode, {
    getId: h => h.id,
    getName: h => h.name,
    rank: h => -doneDays(h, data, today),
    order: gardenOrder.order,
  });

  const canSort = (gamification && ACHIEVEMENTS.length > 1) || data.active.length > 1;
  const startSorting = () => {
    setMode('custom');
    setSorting(true);
  };

  return (
    <div className="space-y-6 pb-4">
      <MeHeader
        title={gamification ? 'Badges & garden' : 'Garden'}
        sort={
          <SortMenu
            mode={mode}
            onMode={setMode}
            sorting={sorting}
            onStartSorting={startSorting}
            onDone={() => setSorting(false)}
            earnedLabel={gamification ? 'Earned first' : 'Most grown first'}
            disabled={!canSort}
          />
        }
      />

      {sorting ? (
        <p className="px-1 text-sm text-ink-2">Drag {gamification ? 'badges and plants' : 'plants'} to rearrange. Saved on this device.</p>
      ) : (
        <figure className="flex gap-3 rounded-2xl bg-accent-soft px-4 py-3">
          <Quote size={16} className="mt-1 shrink-0 text-accent" aria-hidden />
          <div>
            <blockquote className="text-base leading-snug text-ink">{quoteFor(today)}</blockquote>
            <figcaption className="mt-1 text-xs text-ink-2">Today’s reminder</figcaption>
          </div>
        </figure>
      )}

      {!gamification ? null : (
        <>
          {!sorting && <TodayGame />}
          <Section title={`Badges · ${earned.length} of ${ACHIEVEMENTS.length}`}>
            {sorting ? (
              <SortableGrid
                className="grid grid-cols-2 gap-2"
                itemClassName="rounded-2xl"
                items={badges}
                getId={a => a.key}
                getLabel={a => a.title}
                onReorder={ids => badgeOrder.save(ids, ACHIEVEMENTS.map(a => a.key))}
                renderItem={a => <BadgeTile a={a} on={earnedOn.get(a.key)} dateFormat={dateFormat} />}
              />
            ) : (
              <ul className="grid grid-cols-2 gap-2">
                {badges.map(a => (
                  <li key={a.key}>
                    <BadgeTile a={a} on={earnedOn.get(a.key)} dateFormat={dateFormat} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}

      {!gamification && !sorting && (
        <Card>
          <EmptyState title="Rewards are turned off">
            XP, quests and badges are hidden for you. <Link to="/me/settings" className="font-medium text-accent">Turn them on in Me settings</Link>.
          </EmptyState>
        </Card>
      )}

      <Section title="Your garden">
        {data.active.length > 0 ? (
          <Card className="p-2">
            <Garden
              data={data}
              habits={plants}
              sorting={sorting}
              onReorder={ids => gardenOrder.save(ids, data.active.map(h => h.id))}
            />
          </Card>
        ) : (
          <Card><EmptyState title="Nothing planted yet">Each habit grows a plant here as you keep it up. <Link to="/me/habits" className="font-medium text-accent">Add a habit</Link>.</EmptyState></Card>
        )}
      </Section>
    </div>
  );
}

function BadgeTile({ a, on, dateFormat }: { a: Achievement; on: string | undefined; dateFormat: Parameters<typeof formatDate>[1] }) {
  return (
    <Card className="flex h-full min-h-18 items-start gap-3 p-3">
      <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', on ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-3')}>
        <Icon name={a.icon} size={18} />
      </span>
      <div className="min-w-0">
        <p className={cn('text-sm font-medium leading-tight', on ? 'text-ink' : 'text-ink-2')}>{a.title}</p>
        <p className="mt-1 line-clamp-2 text-xs text-ink-2">{on ? `Earned ${formatDate(on, dateFormat)}` : a.description}</p>
      </div>
    </Card>
  );
}

/** Header sort button: choose an order, or turn on drag to rearrange. Shows a check while dragging is on. */
function SortMenu({ mode, onMode, sorting, onStartSorting, onDone, earnedLabel, disabled }: {
  mode: BadgeSort; onMode: (m: BadgeSort) => void; sorting: boolean; onStartSorting: () => void; onDone: () => void; earnedLabel: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    btnRef.current?.focus();
  };
  const options: { value: BadgeSort; label: string }[] = [
    { value: 'custom', label: 'Custom order' },
    { value: 'earned', label: earnedLabel },
    { value: 'name', label: 'Name A–Z' },
  ];

  if (sorting)
    return (
      <button type="button" aria-label="Done sorting" title="Done" onClick={onDone}
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition active:scale-95">
        <Check size={20} strokeWidth={2.6} />
      </button>
    );

  return (
    <div className="relative">
      <button ref={btnRef} type="button" aria-label="Sort" title="Sort" aria-haspopup="menu" aria-expanded={open} disabled={disabled}
        onClick={() => setOpen(o => !o)}
        className={cn('inline-flex size-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-35',
          open || mode !== 'custom' ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:bg-muted')}>
        <ArrowUpDown size={20} />
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-label="Sort badges and garden"
          onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
              const i = items.indexOf(document.activeElement as HTMLButtonElement);
              items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
            }
          }}
          className="absolute right-0 top-12 z-30 w-56 rounded-2xl bg-surface p-1 shadow-lg shadow-black/20 ring-1 ring-black/[0.06] dark:ring-white/[0.08]">
          {options.map(o => (
            <button key={o.value} type="button" role="menuitemradio" aria-checked={mode === o.value}
              onClick={() => { onMode(o.value); close(); }}
              className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-ink hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
              <span className="flex-1">{o.label}</span>
              {mode === o.value && <Check size={16} className="text-accent" aria-hidden />}
            </button>
          ))}
          <div className="mx-3 my-1 h-px bg-line" aria-hidden />
          <button type="button" role="menuitem" onClick={() => { setOpen(false); onStartSorting(); }}
            className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-ink hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
            <span className="flex-1">Drag to rearrange</span>
            <Move size={16} className="text-ink-3" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
