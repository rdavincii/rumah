import { Link } from 'react-router-dom';
import { Quote } from 'lucide-react';
import { Card, EmptyState, Section } from '@/features/me/ui/Card';
import { Icon } from '@/features/me/ui/Icon';
import { cn } from '@/features/me/ui/cn';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useRows, useSettings } from '@/lib/me/data';
import { formatDate } from '@/lib/me/dates';
import { quoteFor } from '@/lib/me/quotes';
import { ACHIEVEMENTS } from '@/lib/me/xp';
import { Garden } from '@/features/me/habits/Garden';
import { useHabitData } from '@/features/me/habits/habitData';
import { TodayGame } from '@/features/me/today/TodayGame';

/** Level, daily quests, badges and the habit garden in one place. */
export default function BadgesPage() {
  const { today, dateFormat, gamification } = useSettings();
  const earned = useRows('achievements');
  const data = useHabitData();
  const earnedOn = new Map(earned.map(a => [a.key, a.earned_on]));

  return (
    <div className="space-y-6 pb-4">
      <MeHeader title="Badges & garden" />

      <figure className="flex gap-3 rounded-2xl bg-accent-soft px-4 py-3.5">
        <Quote size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
        <div>
          <blockquote className="text-[1.0625rem] leading-snug tracking-tight text-ink">{quoteFor(today)}</blockquote>
          <figcaption className="mt-1 text-xs text-ink-2">Today’s reminder</figcaption>
        </div>
      </figure>

      {!gamification ? (
        <Card>
          <EmptyState title="Rewards are turned off">
            XP, quests and badges are hidden for you. <Link to="/me/settings" className="font-medium text-accent">Turn them on in Me settings</Link>.
          </EmptyState>
        </Card>
      ) : (
        <>
          <TodayGame />
          <Section title={`Badges · ${earned.length} of ${ACHIEVEMENTS.length}`}>
            <ul className="grid grid-cols-2 gap-2">
              {ACHIEVEMENTS.map(a => {
                const on = earnedOn.get(a.key);
                return (
                  <li key={a.key}>
                    <Card className={cn('flex h-full gap-2.5 p-3', !on && 'opacity-60')}>
                      <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', on ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}>
                        <Icon name={a.icon} size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-medium leading-tight">{a.title}</p>
                        <p className="text-xs text-ink-2">{on ? `Earned ${formatDate(on, dateFormat)}` : a.description}</p>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          </Section>
        </>
      )}

      <Section title="Your garden">
        {data.active.length > 0 ? (
          <Card className="p-2"><Garden data={data} /></Card>
        ) : (
          <Card><EmptyState title="Nothing planted yet">Each habit grows a plant here as you keep it up. <Link to="/me/habits" className="font-medium text-accent">Add a habit</Link>.</EmptyState></Card>
        )}
      </Section>
    </div>
  );
}
