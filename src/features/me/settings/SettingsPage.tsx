import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Dumbbell, Sparkles } from 'lucide-react';
import { Card, Section } from '@/features/me/ui/Card';
import { Select, TextInput, Toggle } from '@/features/me/ui/Field';
import { MeHeader } from '@/features/me/ui/MeHeader';
import { useSettings } from '@/lib/me/data';
import { deviceTimeZone } from '@/lib/me/dates';
import { CUSTOMISABLE_PROMPTS, DEFAULT_PROMPTS } from '@/features/me/journal/prompts';
import { JournalPasscodeSettings } from '@/features/me/journal/JournalLock';
import { mergedReminders, notificationSupport, requestNotificationPermission, type ReminderKind } from './reminders';

const REMINDER_LABEL: Record<ReminderKind, string> = { habits: 'Habits nudge', morning: 'Morning check-in', evening: 'Evening reflection', gratitude: 'Gratitude' };

function timeZones(): string[] {
  try {
    const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
    if (f) return f('timeZone');
  } catch { /* fall through */ }
  return ['UTC', 'Asia/Kuala_Lumpur', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
}

export default function SettingsPage() {
  const { profile, update, tz, weeklyGoalDays } = useSettings();
  const { hash } = useLocation();
  const reminders = mergedReminders(profile.reminders);
  const [perm, setPerm] = useState(notificationSupport());

  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);

  const setReminder = (k: ReminderKind, patch: Partial<{ enabled: boolean; time: string }>) =>
    update({ reminders: { ...profile.reminders, [k]: { ...reminders[k], ...patch } } });

  async function toggleReminder(k: ReminderKind, enabled: boolean) {
    setReminder(k, { enabled });
    if (enabled && notificationSupport() === 'default') setPerm(await requestNotificationPermission());
  }

  return (
    <div className="space-y-7">
      <MeHeader title="Me settings" subtitle={`Just for ${profile.display_name}`} />

      <Section title="Rewards">
        <Card className="p-4 space-y-4">
          <Toggle label="Show XP, levels and badges" description="Turn off for a quieter app. Your history is kept." checked={profile.gamification_enabled !== false} onChange={v => update({ gamification_enabled: v })} />
          {profile.gamification_enabled !== false && <Select label="Weekly goal (active days)" value={String(weeklyGoalDays)} onChange={e => update({ weekly_goal_days: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'} a week</option>)}</Select>}
        </Card>
      </Section>

      <Section title="Calendar">
        <Card className="p-4 space-y-4">
          <Select label="Week starts on" value={String(profile.week_start)} onChange={e => update({ week_start: Number(e.target.value) as 0 | 1 | 6 })}>
            <option value="1">Monday</option><option value="0">Sunday</option><option value="6">Saturday</option></Select>
          <Select label="Date format" value={profile.date_format} onChange={e => update({ date_format: e.target.value as typeof profile.date_format })}>
            <option value="auto">Automatic</option><option value="dmy">Day / Month</option><option value="mdy">Month / Day</option><option value="ymd">Year-Month-Day</option></Select>
          <Select label="Time format" value={profile.time_format} onChange={e => update({ time_format: e.target.value as typeof profile.time_format })}>
            <option value="auto">Automatic</option><option value="12h">12-hour</option><option value="24h">24-hour</option></Select>
          <Toggle label="Fixed time zone" description={profile.tz_mode === 'fixed' ? undefined : `Following this phone (${tz}).`} checked={profile.tz_mode === 'fixed'}
            onChange={v => update({ tz_mode: v ? 'fixed' : 'auto', ...(v && (!profile.timezone || profile.timezone === 'UTC') ? { timezone: deviceTimeZone() } : {}) })} />
          {profile.tz_mode === 'fixed' && <Select label="Time zone" value={profile.timezone} onChange={e => update({ timezone: e.target.value })}>{timeZones().map(z => <option key={z}>{z}</option>)}</Select>}
        </Card>
      </Section>

      <Section title="Reminders" id="reminders">
        <Card className="p-4 space-y-4">
          <p className="text-sm text-ink-2">Pick the nudges you'd like. They show in the app, and also arrive as phone notifications when Settings → Notifications is on with "My habits, check-ins &amp; to-dos" ticked.</p>
          {(Object.keys(REMINDER_LABEL) as ReminderKind[]).map(k => (
            <div key={k} className="space-y-2">
              <Toggle label={REMINDER_LABEL[k]} checked={reminders[k].enabled} onChange={v => void toggleReminder(k, v)} />
              {reminders[k].enabled && <TextInput aria-label={`${REMINDER_LABEL[k]} time`} type="time" value={reminders[k].time} onChange={e => e.target.value && setReminder(k, { time: e.target.value })} />}
            </div>
          ))}
          <div className="space-y-2 pt-1 border-t border-line">
            <Toggle label="Quiet hours" description="No reminders in this window." checked={reminders.quiet.enabled} onChange={v => update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, enabled: v } } })} />
            {reminders.quiet.enabled && <div className="grid grid-cols-2 gap-3">
              <TextInput label="From" type="time" value={reminders.quiet.start} onChange={e => e.target.value && update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, start: e.target.value } } })} />
              <TextInput label="Until" type="time" value={reminders.quiet.end} onChange={e => e.target.value && update({ reminders: { ...profile.reminders, quiet: { ...reminders.quiet, end: e.target.value } } })} />
            </div>}
          </div>
          {perm === 'denied' && <p className="text-xs text-ink-2">Notifications are blocked for this app in your phone settings. In-app reminders still work.</p>}
        </Card>
      </Section>

      <Section title="Journal privacy" id="journal">
        <JournalPasscodeSettings />
      </Section>

      <Section title="Check-in questions">
        <Card className="p-4 space-y-3">
          <p className="text-sm text-ink-2">Reword the questions to suit you. Leave blank to use the default.</p>
          {CUSTOMISABLE_PROMPTS.map(p => (
            <TextInput key={p.key} label={p.label} placeholder={DEFAULT_PROMPTS[p.key]} maxLength={120} defaultValue={profile.prompts?.[p.key] ?? ''}
              onBlur={e => { const v = e.target.value.trim(); if (v !== (profile.prompts?.[p.key] ?? '')) update({ prompts: { ...profile.prompts, [p.key]: v || undefined } }); }} />
          ))}
        </Card>
      </Section>

      <Section title="Workout and skincare">
        <Card className="divide-y divide-line">
          <Link to="/me/workout?tab=plan" className="flex min-h-14 items-center gap-3 px-4">
            <Dumbbell size={20} className="text-accent" /><span className="flex-1"><span className="block font-medium">Workout plan</span><span className="block text-xs text-ink-2">Goal, training days, level and the habit it ticks</span></span><ChevronRight size={18} className="text-ink-3" />
          </Link>
          <Link to="/me/skincare" className="flex min-h-14 items-center gap-3 px-4">
            <Sparkles size={20} className="text-accent" /><span className="flex-1"><span className="block font-medium">Skincare routine</span><span className="block text-xs text-ink-2">Skin type, retinoid experience and routine habits</span></span><ChevronRight size={18} className="text-ink-3" />
          </Link>
          <div className="p-4">
            <Toggle label="Count product usage when I tick skincare"
              description="Ticking your morning or night routine logs one use of each of your products for that slot (from Inventory), so Rumah knows when to buy more. Un-ticking takes it back."
              checked={profile.onboarding?.skincare?.count_usage !== false}
              onChange={v => update({ onboarding: { ...profile.onboarding, skincare: { ...profile.onboarding?.skincare, count_usage: v } } })} />
          </div>
        </Card>
      </Section>
    </div>
  );
}
