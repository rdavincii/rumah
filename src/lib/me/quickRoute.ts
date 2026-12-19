/**
 * One quick-add box, many destinations. Pure routing of a line of text to:
 *   - a habit tick   "did yoga", "drank water 2", "read 20 pages", "meditated yesterday"
 *   - food / spend   "nasi lemak rm5", "had teh tarik", "bought petrol 50.00"  (the food porter's parser)
 *   - a to-do        anything else, through the planner's quick-add parser ("call mum tomorrow at 7pm")
 *
 * Order matters and is deliberately cautious:
 *   1. A price always means food / spend.
 *   2. A clear habit match wins next (completion verb + a matching habit, or the habit's exact name).
 *   3. Future words ("tomorrow", "next week", "buy ...", "remind ...") mean a to-do.
 *   4. Food drafts with an eat / buy verb in the past, or a food we know, mean food.
 *   5. Otherwise a to-do.
 * The UI shows the chosen route as a chip before anything is saved.
 */
import type { Draft } from '@/lib/food/model';
import { extractPrice } from '@/lib/food/parser';
import { formatSen } from '@/lib/price';
import type { Habit } from './db';
import { addDays, formatDate, formatTime, type DateFormatPref, type LocalDate, type TimeFormatPref } from './dates';
import { parseQuickAdd, type ParsedQuickAdd } from './quickAdd';

export type QuickRoute =
  | { kind: 'empty' }
  | { kind: 'habit'; habit: Habit; date: LocalDate; amount: number | null; label: string }
  | { kind: 'food'; drafts: Draft[]; label: string }
  | { kind: 'plan'; parsed: ParsedQuickAdd; label: string };

export interface RouteOptions {
  habits: readonly Habit[];
  today: LocalDate;
  dateFormat?: DateFormatPref;
  timeFormat?: TimeFormatPref;
  /** Food / spend parser (parseQuickLog bound to now + tz + the member's foods). Omit to never route to food. */
  parseFood?: (text: string) => Draft[];
  /** Today's logged value of a numeric habit, for the preview ("now 1.5 / 2 L"). */
  currentValue?: (habitId: string, date: LocalDate) => number;
}

const DONE_VERB = /^(?:i\s+)?(?:just\s+)?(did|done|finished|completed|drank|drunk|had|went|took|ticked|logged|practi[cs]ed|meditated|walked|ran|read|stretched|journaled|journalled|studied|prayed|flossed)\b\s*/i;
/** Verbs that are themselves the habit ("meditated" -> "meditate"), kept as a word to match on. */
const SELF_VERB: Record<string, string> = {
  meditated: 'meditate', walked: 'walk', ran: 'run', read: 'read', stretched: 'stretch', journaled: 'journal', journalled: 'journal',
  studied: 'study', prayed: 'pray', flossed: 'floss', practiced: 'practice', practised: 'practice',
};
const HABIT_NAME_VERB = /^(drink|do|go|take|have|get|practi[cs]e|daily|morning|evening|night)\s+/i;
const STOP = new Set(['a', 'an', 'the', 'my', 'some', 'of', 'for', 'to', 'and', 'with', 'session', 'today']);
const UNIT_WORDS = 'glass(?:es)?|cups?|l|litres?|liters?|ml|mins?|minutes?|km|pages?|steps?|times|x|reps|hours?|hrs?|h|sets?';
const FUTURE = /\b(tomorrow|tmr|tmrw|tonight|next|later|remind|reminder|todo|to-do|to do|need to|needs to|must|should|by (?:mon|tue|wed|thu|fri|sat|sun)|on (?:mon|tue|wed|thu|fri|sat|sun))\b/i;
const TODO_START = /^(buy|get|pick up|grab|order|book|call|ring|text|email|message|pay|cook|make|clean|fix|send|remember|renew|return|collect|bring|check|schedule|plan|wash|tidy|sort)\b/i;
const FOOD_PAST = /\b(ate|eaten|had|drank|makan|minum|dah makan|sarapan|bought|paid|spent|purchased|ordered|beli|bayar|breakfast|lunch|dinner|supper|brunch|snack)\b/i;
const GLASS: Record<string, number> = { l: 0.25, ml: 250 };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const words = (s: string) => norm(s).split(' ').filter(w => w && !STOP.has(w));
const round2 = (n: number) => Math.round(n * 100) / 100;
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '');

function matchScore(phrase: string, habit: Habit): number {
  const n = norm(habit.name);
  const nv = norm(habit.name.replace(HABIT_NAME_VERB, ''));
  if (!phrase) return 0;
  if (phrase === n || phrase === nv) return 3;
  if (phrase.length >= 3 && ((' ' + n).includes(' ' + phrase) || (nv.length >= 3 && (' ' + phrase).includes(' ' + nv)))) return 2;
  const pw = words(phrase).map(stem).filter(w => w.length >= 3);
  const hw = new Set(words(habit.name).map(stem));
  if (pw.length > 0 && pw.every(w => hw.has(w))) return 2;
  return 0;
}

interface HabitHit { habit: Habit; amount: number | null; date: LocalDate; unitNote: string }

/** Habit tick, if the text clearly is one. */
export function matchHabit(text: string, habits: readonly Habit[], today: LocalDate): HabitHit | null {
  let s = ' ' + text.trim() + ' ';
  let date = today;
  if (/\s(yesterday|semalam)\s/i.test(s)) { date = addDays(today, -1); s = s.replace(/\s(yesterday|semalam)\s/gi, ' '); }
  s = s.replace(/\s(today|just now|this morning|tonight)\s/gi, ' ').trim();

  const verb = DONE_VERB.exec(s);
  let selfWord = '';
  if (verb) {
    const v = verb[1]!.toLowerCase();
    selfWord = SELF_VERB[v] ?? '';
    s = s.slice(verb[0].length);
  }

  // number (+ unit)
  let amount: number | null = null, unit = '';
  const num = new RegExp(String.raw`(?:^|\s)(\d+(?:[.,]\d+)?)\s*(${UNIT_WORDS})?(?=\s|$)`, 'i').exec(s);
  if (num) {
    amount = Number(num[1]!.replace(',', '.'));
    unit = (num[2] ?? '').toLowerCase();
    s = (s.slice(0, num.index) + ' ' + s.slice(num.index + num[0].length));
  } else {
    // a unit word left without a number ("drank a glass of water") counts as one
    const one = new RegExp(String.raw`\b(?:a|an|one)\s+(glass|cup)\b`, 'i').exec(s);
    if (one) { amount = 1; unit = one[1]!.toLowerCase(); s = s.replace(one[0], ' '); }
  }
  const phrase = norm(s.replace(new RegExp(String.raw`\b(${UNIT_WORDS}|of)\b`, 'gi'), ' '));
  const candidates = [phrase, selfWord && phrase ? `${selfWord} ${phrase}` : '', selfWord].filter(Boolean);

  let best: { h: Habit; score: number } | null = null;
  for (const h of habits) {
    if (h.archived_at || h.deleted_at) continue;
    const score = Math.max(0, ...candidates.map(c => matchScore(c, h)));
    if (score > (best?.score ?? 0)) best = { h, score };
  }
  if (!best) return null;
  // Without a "did / drank ..." verb only the habit's exact name counts ("yoga", "water 2").
  if (!verb && best.score < 3) return null;
  if (verb && best.score < 2) return null;

  const h = best.h;
  let unitNote = '';
  if (amount !== null && h.target_value) {
    const hu = (h.target_unit ?? '').toLowerCase();
    const step = GLASS[hu];
    const glasses = unit.startsWith('glass') || unit.startsWith('cup') || (!unit && step !== undefined && Number.isInteger(amount) && amount <= 12 && !(hu === 'ml' && amount >= 50));
    if (step !== undefined && glasses) {
      unitNote = ` (${amount} ${amount === 1 ? 'glass' : 'glasses'})`;
      amount = round2(amount * step);
    } else if (step !== undefined && (unit === 'ml' || unit === 'l' || unit.startsWith('lit'))) {
      const inMl = unit === 'ml' ? amount : amount * 1000;
      amount = round2(hu === 'ml' ? inMl : inMl / 1000);
    }
  }
  if (amount !== null && !(amount > 0)) amount = null;
  return { habit: h, amount: h.target_value ? amount : null, date, unitNote };
}

function money(sen: number): string {
  return formatSen(sen);
}

export function describeFood(drafts: readonly Draft[]): string {
  const first = drafts[0];
  if (!first) return 'Food or spend';
  const meals = drafts.filter(d => d.meal).length;
  const spend = drafts.reduce((s, d) => s + (d.expense?.amountSen ?? 0), 0);
  const what = meals && spend ? 'Meal + spend' : meals ? 'Meal' : 'Spend';
  const name = first.item || first.meal?.foodName || 'entry';
  return `${what}: ${name}${drafts.length > 1 ? ` +${drafts.length - 1} more` : ''}${spend ? ` · ${money(spend)}` : ''} (review before saving)`;
}

export function routeQuickText(text: string, o: RouteOptions): QuickRoute {
  const t = text.trim();
  if (!t) return { kind: 'empty' };
  const df = o.dateFormat ?? 'auto', tf = o.timeFormat ?? 'auto';
  const hasPrice = !!extractPrice(t);
  const food = () => {
    const drafts = o.parseFood ? o.parseFood(t) : [];
    return drafts.length ? ({ kind: 'food', drafts, label: describeFood(drafts) } as const) : null;
  };

  if (hasPrice) {
    const f = food();
    if (f) return f;
  } else if (!FUTURE.test(t)) {
    const hit = matchHabit(t, o.habits, o.today);
    if (hit) {
      const h = hit.habit;
      const when = hit.date === o.today ? '' : ` for ${formatDate(hit.date, df)}`;
      let label: string;
      if (hit.amount !== null && h.target_value) {
        const now = o.currentValue?.(h.id, hit.date) ?? 0;
        const total = round2(now + hit.amount);
        label = `Add ${hit.amount}${h.target_unit ? ' ' + h.target_unit : ''}${hit.unitNote} to “${h.name}”${when} · ${total} / ${h.target_value}${h.target_unit ? ' ' + h.target_unit : ''}`;
      } else label = `Tick “${h.name}”${when}`;
      return { kind: 'habit', habit: h, date: hit.date, amount: hit.amount, label };
    }
    const future = FUTURE.test(t) || TODO_START.test(t);
    if (!future) {
      const p = parseQuickAdd(t, o.today, df);
      const dated = p.date !== null && p.date > o.today;
      const drafts = !dated && o.parseFood ? o.parseFood(t) : [];
      if (drafts.length && (FOOD_PAST.test(t) || drafts.some(d => d.meal && d.meal.kcal !== null))) {
        return { kind: 'food', drafts, label: describeFood(drafts) };
      }
    }
  }

  const parsed = parseQuickAdd(t, o.today, df);
  if (!parsed.title) return { kind: 'empty' };
  const when = parsed.date ? formatDate(parsed.date, df) : formatDate(o.today, df);
  const label = `To-do: ${parsed.title} · ${when}${parsed.startTime ? ' ' + formatTime(parsed.startTime, tf) : ''}`;
  return { kind: 'plan', parsed, label };
}
