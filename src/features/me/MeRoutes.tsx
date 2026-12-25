// Me tab: habits, workouts, skincare routine, journal, progress, badges (ported from Daymark).
// Nested routes live under /me/* so this feature owns its own pages.
import { useState, type ReactNode } from 'react';
import { ArrangeSheet } from '@/components/Arrange';
import { ArrangeFooter } from '@/components/Layout';
import { cx } from '@/components/ui';
import { useWide } from '@/lib/useMedia';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';
import { applyOrder, toggleHidden, useListOrder, useSectionLayout } from '@/lib/order';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { BookLock, ChartLine, ChevronRight, Droplet, Dumbbell, ListChecks, Medal, Search, Settings, type LucideIcon } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useMemberId, useSettings } from '@/lib/me/data';
import { useReminders } from '@/features/me/settings/reminders';
import { HabitsPage } from '@/features/me/habits/HabitsPage';
import { HabitDetailPage } from '@/features/me/habits/HabitDetailPage';
import WorkoutPage from '@/features/me/workout/WorkoutPage';
import SkincarePage from '@/features/me/skincare/SkincarePage';
import JournalPage from '@/features/me/journal/JournalPage';
import ProgressPage from '@/features/me/progress/ProgressPage';
import BadgesPage from '@/features/me/progress/BadgesPage';
import SearchPage from '@/features/me/search/SearchPage';
import SettingsPage from '@/features/me/settings/SettingsPage';
import { TodayCheckin, TodayGame, TodayHabits, TodaySkincareWeek, TodayWater, TodayWorkout } from '@/features/me/today';

export function MeRoutes() {
  return (
    <>
      <Routes>
        <Route index element={<MeHome />} />
        <Route path="habits" element={<HabitsPage />} />
        <Route path="habits/:id" element={<HabitDetailPage />} />
        <Route path="workout" element={<WorkoutPage />} />
        <Route path="skincare" element={<SkincarePage />} />
        <Route path="journal" element={<JournalPage />} />
        <Route path="progress" element={<ProgressPage />} />
        <Route path="badges" element={<BadgesPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/me" replace />} />
      </Routes>
    </>
  );
}

/** In-app reminders (habits, check-ins) for the current member while Rumah is open. Can be mounted app-wide. */
export function MeReminders() {
  useReminders();
  return null;
}

// Check-in and water share one half-and-half row, so 'water' is not its own section.
const ME_SECTIONS = ['habits', 'game', 'checkin', 'workout', 'skincare', 'more'] as const;
type MeSection = (typeof ME_SECTIONS)[number];
const ME_SECTION_LABELS: Record<MeSection, string> = {
  habits: 'Habits today',
  game: 'Level and quests',
  checkin: 'Check-in and water (side by side)',
  workout: 'Workout',
  skincare: 'Skincare week',
  more: 'Links to everything in Me',
};

function MeHome() {
  const { gamification } = useSettings();
  const memberId = useMemberId();
  const [layout, saveLayout] = useSectionLayout<MeSection>(`rumah.layout.me.${memberId}`, ME_SECTIONS);
  const hubOrder = useListOrder('meHub');
  const [arrange, setArrange] = useState(false);
  const hub: { to: string; icon: LucideIcon; title: string; note: string }[] = [
    { to: '/me/habits', icon: ListChecks, title: 'Habits', note: 'Add, edit, reorder and archive' },
    { to: '/me/workout', icon: Dumbbell, title: 'Workout', note: 'Routine, sessions, body map and goals' },
    { to: '/me/skincare', icon: Droplet, title: 'Skincare routine', note: 'Morning and night steps with your products' },
    { to: '/me/journal', icon: BookLock, title: 'Journal', note: 'Private, locked with your passcode' },
    { to: '/me/progress', icon: ChartLine, title: 'Progress', note: 'Charts, streaks and records' },
    { to: '/me/badges', icon: Medal, title: gamification ? 'Badges and garden' : 'Garden', note: gamification ? 'Level, quests, badges and your garden' : 'Your habit garden' },
    { to: '/me/search', icon: Search, title: 'Search', note: 'Habits, to-dos and your journal' },
    { to: '/me/settings', icon: Settings, title: 'Me settings', note: 'Rewards, week, reminders and privacy' },
  ];
  const hubSorted = applyOrder(hub, hubOrder.order, (h) => h.to);
  const blocks: Record<MeSection, ReactNode> = {
    habits: <TodayHabits />,
    game: gamification && <TodayGame />,
    checkin: (
      <div className="grid grid-cols-2 gap-3">
        <TodayCheckin compact />
        <TodayWater compact />
      </div>
    ),
    workout: <TodayWorkout />,
    skincare: <TodaySkincareWeek />,
    more: (
      <Card>
        <ul className="divide-y divide-line [--sep-inset:52px]">
          {hubSorted.map(({ to, icon: Icon, title, note }) => (
            <li key={to}>
              <Link to={to} className="flex min-h-15 items-center gap-4 px-4 py-2 hover:bg-muted">
                <Icon size={20} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{title}</span>
                  <span className="block truncate text-[13px] text-ink-3">{note}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    ),
  };
  const shown = layout.order.filter((k) => !layout.hidden.includes(k));
  const wide = useWide();
  const RIGHT: MeSection[] = ['checkin', 'skincare', 'more'];
  const left = shown.filter((k) => !RIGHT.includes(k));
  const right = shown.filter((k) => RIGHT.includes(k));
  const columns = wide && left.length && right.length ? [left, right] : [shown];
  return (
    <>
      <MeHeader title="Me" back={null} main />
      <div className={cx(columns.length > 1 && 'grid grid-cols-2 gap-x-14')}>
        {columns.map((keys, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-7 *:empty:hidden">
            {keys.map((k) => (
              <div key={k}>{blocks[k]}</div>
            ))}
          </div>
        ))}
      </div>
      <ArrangeFooter onClick={() => setArrange(true)} />

      {arrange && (
        <ArrangeSheet
          title="Arrange Me"
          entries={ME_SECTIONS.map((k) => ({ key: k, label: ME_SECTION_LABELS[k] }))}
          order={layout.order}
          hidden={layout.hidden}
          onReorder={(ids) => saveLayout((l) => ({ ...l, order: ids as MeSection[] }))}
          onToggle={(k) => saveLayout((l) => toggleHidden(l, k as MeSection))}
          onReset={() => {
            saveLayout(() => ({ order: [...ME_SECTIONS], hidden: [] }));
            hubOrder.reset();
          }}
          onClose={() => setArrange(false)}
        >
          <h3 className="mb-2 mt-6 text-[15px] font-semibold">Links at the end</h3>
          <Card className="bg-muted/40">
            <SortableList
              className="divide-y divide-line"
              itemClassName={SORT_ITEM}
              items={hubSorted}
              getId={(h) => h.to}
              getLabel={(h) => h.title}
              onReorder={(ids) => hubOrder.save(ids)}
              renderItem={(h, { handle }) => <SortRow leading={<h.icon size={18} className="text-ink-3" />} title={h.title} handle={handle} />}
            />
          </Card>
        </ArrangeSheet>
      )}
    </>
  );
}
