// Me tab: habits, workouts, skincare routine, journal, progress, badges (ported from Daymark).
// Nested routes live under /me/* so this feature owns its own pages.
import { useState, type ReactNode } from 'react';
import { ArrangeButton, ArrangeSheet, Slot } from '@/components/Arrange';
import { SORT_ITEM, SortRow, SortableList } from '@/components/Sortable';
import { applyOrder, toggleHidden, useListOrder, useSectionLayout } from '@/lib/order';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { BookLock, ChartLine, ChevronRight, Dumbbell, ListChecks, Medal, Search, Settings, SlidersHorizontal, Sparkles } from 'lucide-react';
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
import { TodayCheckin, TodayGame, TodayHabits, TodaySkincare, TodayWater, TodayWorkout } from '@/features/me/today';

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

const ME_SECTIONS = ['habits', 'game', 'checkin', 'workout', 'skincare', 'water', 'more'] as const;
type MeSection = (typeof ME_SECTIONS)[number];
const ME_SECTION_LABELS: Record<MeSection, string> = {
  habits: 'Habits today',
  game: 'Level & quests',
  checkin: 'Daily check-in',
  workout: 'Workout',
  skincare: 'Skincare',
  water: 'Water',
  more: 'More',
};

function MeHome() {
  const { gamification } = useSettings();
  const memberId = useMemberId();
  const [layout, saveLayout] = useSectionLayout<MeSection>(`rumah.layout.me.${memberId}`, ME_SECTIONS);
  const hubOrder = useListOrder('meHub');
  const [arrange, setArrange] = useState(false);
  const hub: { to: string; icon: ReactNode; title: string; note: string }[] = [
    { to: '/me/habits', icon: <ListChecks size={18} />, title: 'Habits', note: 'Add, edit, reorder and archive' },
    { to: '/me/workout', icon: <Dumbbell size={18} />, title: 'Workout', note: 'Routine, sessions, body map and goals' },
    { to: '/me/skincare', icon: <Sparkles size={18} />, title: 'Skincare routine', note: 'Morning and night steps with your products' },
    { to: '/me/journal', icon: <BookLock size={18} />, title: 'Journal', note: 'Private, locked with your passcode' },
    { to: '/me/progress', icon: <ChartLine size={18} />, title: 'Progress', note: 'Charts, streaks and records' },
    { to: '/me/badges', icon: <Medal size={18} />, title: gamification ? 'Badges & garden' : 'Garden', note: gamification ? 'Level, quests, badges and your garden' : 'Your habit garden' },
    { to: '/me/search', icon: <Search size={18} />, title: 'Search', note: 'Habits, to-dos and your journal' },
    { to: '/me/settings', icon: <Settings size={18} />, title: 'Me settings', note: 'Rewards, week, reminders and privacy' },
  ];
  const hubSorted = applyOrder(hub, hubOrder.order, (h) => h.to);
  return (
    <div className="flex flex-col gap-5 pb-4">
      <MeHeader
        title="Me"
        back={null}
        actions={
          <Link to="/me/settings" aria-label="Me settings" title="Me settings" className="press grid size-10 place-items-center rounded-full text-ink-2 hover:bg-muted">
            <SlidersHorizontal size={20} aria-hidden />
          </Link>
        }
        sort={<ArrangeButton onClick={() => setArrange(true)} />}
        main
      />

      <Slot layout={layout} k="habits"><TodayHabits /></Slot>
      <Slot layout={layout} k="game"><TodayGame /></Slot>
      <Slot layout={layout} k="checkin"><TodayCheckin /></Slot>
      <Slot layout={layout} k="workout"><TodayWorkout /></Slot>
      <Slot layout={layout} k="skincare"><TodaySkincare /></Slot>
      <Slot layout={layout} k="water"><TodayWater /></Slot>

      <Slot layout={layout} k="more">
        <section className="space-y-2">
          <h2 className="px-1 text-sm font-semibold text-ink-2">More</h2>
          <Card className="divide-y divide-line overflow-hidden">
            {hubSorted.map((h) => (
              <HubLink key={h.to} {...h} />
            ))}
          </Card>
        </section>
      </Slot>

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
          <h3 className="mb-2 mt-5 px-1 text-sm font-semibold text-ink-2">More links</h3>
          <Card className="bg-muted/40">
            <SortableList
              className="divide-y divide-line"
              itemClassName={SORT_ITEM}
              items={hubSorted}
              getId={(h) => h.to}
              getLabel={(h) => h.title}
              onReorder={(ids) => hubOrder.save(ids)}
              renderItem={(h, { handle }) => <SortRow leading={<span className="text-accent">{h.icon}</span>} title={h.title} handle={handle} />}
            />
          </Card>
        </ArrangeSheet>
      )}
    </div>
  );
}

function HubLink({ to, icon, title, note }: { to: string; icon: ReactNode; title: string; note: string }) {
  return (
    <Link to={to} className="press flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-muted">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent" aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-2">{note}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}
