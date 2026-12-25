/**
 * React glue for the Me features: one MemberEngine + journal vault per household member,
 * Daymark-style hooks (useEngine, useRows, useSettings) without providers.
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { appStore, currentMemberId, useMe } from '@/app/state';
import { toast as rumahToast } from '@/components/toast';
import { deviceTimeZone, isValidTimeZone, minutesNowIn, todayIn, type DateFormatPref, type LocalDate, type TimeFormatPref, type Weekday } from './dates';
import { MemberEngine, PROFILE_DEFAULTS } from './engine';
import { MemberVault } from './vault';
import { setToastSink } from './toast';
import { play } from '../sfx';
import type { Ctx } from './actions';
import type { Profile, TableMap, TableName } from './db';

export { PROFILE_DEFAULTS };

setToastSink((text, opts) => {
  if (opts.kind === 'success' || opts.kind === 'reward') play(opts.kind === 'reward' ? 'done' : 'save');
  else if (opts.kind === 'error') play('error');
  const msg = opts.detail ? `${text}. ${opts.detail}` : text;
  rumahToast(msg, opts.action?.run, opts.ms ?? (opts.action ? 6000 : 3200));
});

const engines = new Map<string, MemberEngine>();
const vaults = new Map<string, MemberVault>();

export function vaultFor(memberId: string): MemberVault {
  let v = vaults.get(memberId);
  if (!v) vaults.set(memberId, (v = new MemberVault(memberId)));
  return v;
}

export function engineFor(memberId: string): MemberEngine {
  let e = engines.get(memberId);
  if (!e) {
    e = new MemberEngine(appStore, memberId, {
      vault: vaultFor(memberId),
      onError: (m) => rumahToast(`Could not save your journal: ${m}`),
    });
    engines.set(memberId, e);
  }
  return e;
}

/** Lock every journal (member switched, or the app was hidden for a while). */
export function lockAllJournals(): void {
  vaults.forEach((v) => v.lock());
  engines.forEach((e) => e.clearDrafts());
}

// Lock when the person using the app changes, and after 10 minutes in the background.
const HIDDEN_LOCK_MS = 10 * 60_000;
let lastMember = currentMemberId();
appStore.subscribe(() => {
  const m = currentMemberId();
  if (m !== lastMember) {
    lastMember = m;
    lockAllJournals();
  }
});
if (typeof document !== 'undefined') {
  let hiddenAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      timer = setTimeout(lockAllJournals, HIDDEN_LOCK_MS);
    } else {
      clearTimeout(timer);
      if (hiddenAt && Date.now() - hiddenAt >= HIDDEN_LOCK_MS) lockAllJournals();
      hiddenAt = 0;
    }
  });
}

const FALLBACK_ID = 'me';

export function useMemberId(): string {
  return useMe()?.id ?? FALLBACK_ID;
}

export function useEngine(): MemberEngine {
  return engineFor(useMemberId());
}

export function useRows<T extends TableName>(table: T): readonly TableMap[T][] {
  const engine = useEngine();
  return useSyncExternalStore(engine.subscribe, () => engine.rows(table));
}

/** The current member's journal vault; re-renders when it locks, unlocks or decrypts. */
export function useVault(): MemberVault {
  const v = vaultFor(useMemberId());
  useSyncExternalStore(v.subscribe, () => v.version);
  return v;
}

// ---------------------------------------------------------------- clock
let tick = 0;
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | undefined;
let lastStamp = '';
function checkClock() {
  const d = new Date();
  const stamp = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;
  if (stamp !== lastStamp) {
    lastStamp = stamp;
    tick++;
    clockListeners.forEach((l) => l());
  }
}
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  if (!clockTimer) {
    clockTimer = setInterval(checkClock, 20_000);
    document.addEventListener('visibilitychange', checkClock);
  }
  return () => {
    clockListeners.delete(l);
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = undefined;
      document.removeEventListener('visibilitychange', checkClock);
    }
  };
}

export interface SettingsValue {
  profile: Profile;
  tz: string;
  today: LocalDate;
  minutesNow: number;
  weekStart: Weekday;
  dateFormat: DateFormatPref;
  timeFormat: TimeFormatPref;
  gamification: boolean;
  weeklyGoalDays: number;
  ctx: Ctx;
  update(patch: Partial<Omit<Profile, 'id'>>): void;
}

export function useSettings(): SettingsValue {
  const engine = useEngine();
  const me = useMe();
  const userId = engine.userId;
  const rows = useRows('profiles');
  const row = rows.find((r) => r.id === userId);
  const t = useSyncExternalStore(subscribeClock, () => tick);

  const profile = useMemo<Profile>(() => {
    const p = { ...(engine.get('profiles', userId) as Profile), ...(row ?? {}) };
    if (!row?.display_name || row.display_name === PROFILE_DEFAULTS.display_name) p.display_name = me?.name || p.display_name;
    return p;
  }, [engine, row, userId, me?.name]);

  const tz = profile.tz_mode === 'fixed' && isValidTimeZone(profile.timezone) ? profile.timezone : deviceTimeZone();
  const clock = useMemo(() => {
    void t;
    return { today: todayIn(tz), minutes: minutesNowIn(tz) };
  }, [tz, t]);

  const update = useCallback(
    (patch: Partial<Omit<Profile, 'id'>>) => {
      engine.upsert('profiles', userId, patch, { timezone: deviceTimeZone() });
    },
    [engine, userId],
  );

  const weekStart = (Number(profile.week_start) as Weekday) ?? 1;
  const gamification = profile.gamification_enabled !== false;
  const weeklyGoalDays = Number(profile.weekly_goal_days) || 5;

  const ctx = useMemo<Ctx>(
    () => ({ engine, userId, today: clock.today, weekStart, gamification, weeklyGoalDays }),
    [engine, userId, clock.today, weekStart, gamification, weeklyGoalDays],
  );

  return useMemo<SettingsValue>(
    () => ({
      profile, tz, today: clock.today, minutesNow: clock.minutes, weekStart,
      dateFormat: profile.date_format, timeFormat: profile.time_format, gamification, weeklyGoalDays, ctx, update,
    }),
    [profile, tz, clock, weekStart, gamification, weeklyGoalDays, ctx, update],
  );
}

/** Daymark's sync badge is not needed: Rumah shows sync in the page header. */
export function useSyncStatus() {
  return { state: 'synced' as const, pending: 0, rejected: 0, conflicts: 0, lastSyncedAt: null, error: null, needsSignIn: false };
}
