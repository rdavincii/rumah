// "Find": every screen and setting by the words people use for it, plus the household's own things.
import { dayKey } from './food/time';
import type { Tables } from './types';

export interface Place {
  to: string;
  label: string;
  /** Where it lives, shown under the name. */
  where: string;
  /** Other words that should find it. */
  words: string;
}

export const PLACES: Place[] = [
  { to: '/', label: 'Today', where: 'Tab', words: 'home start overview' },
  { to: '/chores', label: 'To-dos and chores', where: 'Today', words: 'task cleaning household reminder appointment plan history who did' },
  { to: '/inventory', label: 'Stock', where: 'Kitchen', words: 'inventory shelf items groceries pantry toiletries home' },
  { to: '/inventory?filter=low', label: 'Running low', where: 'Stock', words: 'out finished buy restock' },
  { to: '/inventory?filter=expiring', label: 'Use soon', where: 'Stock', words: 'expiry expiring expired best before' },
  { to: '/shopping', label: 'Shopping list', where: 'Kitchen', words: 'buy groceries shop list' },
  { to: '/food', label: 'Meals', where: 'Kitchen', words: 'food calories kcal eat lunch dinner breakfast nutrition protein' },
  { to: '/food/library', label: 'Recipes and my foods', where: 'Meals', words: 'recipe cook library food' },
  { to: '/food/settings', label: 'Calorie and protein goals', where: 'Meals', words: 'target goal food settings weight profile kcal kj macros' },
  { to: '/spending', label: 'Money', where: 'Tab', words: 'spending expense budget income bills net csv export' },
  { to: '/spending?add=income', label: 'Add income', where: 'Money', words: 'salary pay' },
  { to: '/spending?add=bill', label: 'Add a bill', where: 'Money', words: 'subscription recurring rent internet electricity' },
  { to: '/spending/statements', label: 'Bank statements', where: 'Money', words: 'statement pdf csv scan import maybank cimb tng transactions undo' },
  { to: '/me', label: 'Me', where: 'Tab', words: 'habits personal' },
  { to: '/me/habits', label: 'Habits', where: 'Me', words: 'streak routine daily tick water' },
  { to: '/me/workout', label: 'Workout', where: 'Me', words: 'gym exercise training body muscle session' },
  { to: '/me/skincare', label: 'Skincare routine', where: 'Me', words: 'retinol sunscreen morning night bath body' },
  { to: '/me/journal', label: 'Journal and check-ins', where: 'Me', words: 'diary gratitude mood passcode evening morning' },
  { to: '/me/progress', label: 'Progress', where: 'Me', words: 'charts streaks records statistics' },
  { to: '/me/badges', label: 'Badges and garden', where: 'Me', words: 'level xp quests chest plants' },
  { to: '/me/search', label: 'Search the journal', where: 'Me', words: 'find entries gratitude check-in dates' },
  { to: '/me/settings', label: 'Me settings', where: 'Me', words: 'reminders week start privacy rewards xp' },
  { to: '/settings', label: 'Settings', where: 'Profile', words: 'people members theme dark light sync google sheet backup notifications locations' },
  { to: '/settings/shortcut', label: 'iPhone photo shortcut', where: 'Settings', words: 'share siri shortcut meal photo receipt send script' },
];

export interface Hit {
  key: string;
  label: string;
  note: string;
  to: string;
  kind: 'place' | 'item' | 'todo' | 'meal' | 'spend' | 'habit';
  itemId?: string;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** 3 = starts with it, 2 = a word starts with it, 1 = contains it, 0 = no. Every typed word must match. */
export function score(text: string, q: string): number {
  const t = norm(text);
  let best = 3;
  for (const w of norm(q).split(/\s+/).filter(Boolean)) {
    const i = t.indexOf(w);
    if (i < 0) return 0;
    best = Math.min(best, i === 0 ? 3 : /[^a-z0-9]/.test(t[i - 1]!) ? 2 : 1);
  }
  return best;
}

type Find = Pick<Tables, 'items' | 'locations' | 'chores' | 'meals' | 'expenses' | 'habits' | 'plans'>;

/** Results in groups, best first. At most `limit` per kind so one long group never hides the rest. */
export function findAll(q: string, d: Find, memberId: string, tz: string, limit = 6): Hit[] {
  if (!q.trim()) return [];
  const rank = <T>(rows: readonly T[], text: (t: T) => string, hit: (t: T) => Hit): Hit[] =>
    rows
      .map((r) => ({ r, s: score(text(r), q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, limit)
      .map((x) => hit(x.r));

  // Meals and spends repeat: one line per name, the latest one.
  const once = <T extends { ts: number }>(rows: readonly T[], name: (t: T) => string) => {
    const seen = new Map<string, T>();
    for (const r of rows) {
      const k = norm(name(r));
      const cur = seen.get(k);
      if (k && (!cur || r.ts > cur.ts)) seen.set(k, r);
    }
    return [...seen.values()];
  };
  const day = (ts: number) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: tz });
  const place = new Map(d.locations.map((l) => [l.id, l.name]));

  return [
    ...rank(PLACES, (p) => `${p.label} ${p.words}`, (p) => ({ key: p.to, label: p.label, note: p.where, to: p.to, kind: 'place' })).slice(0, 4),
    ...rank(
      d.items.filter((i) => !i.archived),
      (i) => [i.name, i.brand, place.get(i.locationId ?? '')].filter(Boolean).join(' '),
      (i) => ({ key: i.id, label: i.name, note: place.get(i.locationId ?? '') ?? 'Stock', to: `/item/${i.id}`, kind: 'item', itemId: i.id }),
    ),
    ...rank(d.habits.filter((h) => !h.archived_at && h.user_id === memberId), (h) => h.name, (h) => ({ key: h.id, label: h.name, note: 'Habit', to: `/me/habits/${h.id}`, kind: 'habit' })),
    ...rank(d.plans.filter((p) => p.status === 'open' && p.user_id === memberId), (p) => p.title, (p) => ({ key: p.id, label: p.title, note: 'To-do', to: '/chores', kind: 'todo' })),
    ...rank(d.chores.filter((c) => !c.archived), (c) => [c.name, c.area].filter(Boolean).join(' '), (c) => ({ key: c.id, label: c.name, note: 'Household chore', to: '/chores', kind: 'todo' })),
    ...rank(once(d.meals.filter((m) => m.memberId === memberId), (m) => m.foodName ?? ''), (m) => m.foodName ?? '', (m) => ({ key: m.id, label: m.foodName, note: `Meal, last on ${day(m.ts)}`, to: `/food?day=${dayKey(m.ts, tz)}`, kind: 'meal' })),
    ...rank(
      once(d.expenses.filter((e) => e.scope === 'household' || e.memberId === memberId), (e) => `${e.item} ${e.merchant ?? ''}`),
      (e) => `${e.item} ${e.merchant ?? ''}`,
      (e) => ({ key: e.id, label: e.item, note: [`Spend on ${day(e.ts)}`, e.merchant].filter(Boolean).join(', '), to: `/spending?month=${dayKey(e.ts, tz).slice(0, 7)}&q=${encodeURIComponent(e.item)}`, kind: 'spend' }),
    ),
  ];
}
