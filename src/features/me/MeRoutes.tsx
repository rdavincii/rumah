// Me tab: habits, workouts, skincare routine, journal, progress, badges (ported from Daymark).
// Nested routes live under /me/* so this feature owns its own pages.
import type { ReactNode } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { BookLock, ChartLine, ChevronRight, Dumbbell, ListChecks, Medal, Search, Settings, Sparkles } from 'lucide-react';
import { Card } from '@/features/me/ui/Card';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useSettings } from '@/lib/me/data';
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

function MeHome() {
  const { gamification } = useSettings();
  return (
    <div className="space-y-5 pb-4">
      <MeHeader
        title="Me"
        back={null}
        actions={
          <Link to="/me/settings" aria-label="Me settings" className="press grid size-10 place-items-center rounded-full text-ink-2 hover:bg-muted">
            <Settings size={20} aria-hidden />
          </Link>
        }
      />

      <TodayHabits />
      <TodayGame />
      <TodayCheckin />

      <TodayWorkout />
      <TodaySkincare />
      <TodayWater />

      <section className="space-y-2">
        <h2 className="px-1 text-sm font-semibold text-ink-2">More</h2>
        <Card className="divide-y divide-line overflow-hidden">
          <HubLink to="/me/habits" icon={<ListChecks size={18} />} title="Habits" note="Add, edit, reorder and archive" />
          <HubLink to="/me/workout" icon={<Dumbbell size={18} />} title="Workout" note="Routine, sessions, body map and goals" />
          <HubLink to="/me/skincare" icon={<Sparkles size={18} />} title="Skincare routine" note="Morning and night steps with your products" />
          <HubLink to="/me/journal" icon={<BookLock size={18} />} title="Journal" note="Private, locked with your passcode" />
          <HubLink to="/me/progress" icon={<ChartLine size={18} />} title="Progress" note="Charts, streaks and records" />
          <HubLink to="/me/badges" icon={<Medal size={18} />} title={gamification ? 'Badges & garden' : 'Garden'} note={gamification ? 'Level, quests, badges and your garden' : 'Your habit garden'} />
          <HubLink to="/me/search" icon={<Search size={18} />} title="Search" note="Habits, to-dos and your journal" />
          <HubLink to="/me/settings" icon={<Settings size={18} />} title="Me settings" note="Rewards, week, reminders and privacy" />
        </Card>
      </section>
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
