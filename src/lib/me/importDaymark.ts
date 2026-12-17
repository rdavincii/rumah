/**
 * Import a Daymark JSON export (Daymark: Settings -> Export -> JSON) for one Rumah member.
 *
 * Pure planning step: it returns Rumah ops and does not touch the store. Ported from Daymark's
 * importData.ts:
 *  - user_id becomes the member id.
 *  - Ids are rewritten deterministically for this member (stableId), so importing the same file
 *    twice changes nothing, and one-per-day records (completions, check-ins, gratitude, XP,
 *    achievements) get exactly the id MemberEngine / actions.ts would give them.
 *  - Habit, plan, routine and workout ids are remapped, including references and XP event keys.
 *  - Deleted, invalid and orphaned rows are skipped. Unknown columns are dropped. null -> omitted.
 *  - Journal, gratitude and check-in text is private in Rumah: it is encrypted with `encrypt`
 *    (the member's unlocked journal key). Without it the import is refused if the file has any
 *    private text, so plain journal text never reaches the shared Sheet.
 */
import type { Op } from '@/lib/types';
import { BOOLEAN_FIELDS, JSON_FIELDS, NUMERIC_FIELDS } from '@/lib/types';
import type { TableName } from './db';
import { DEFAULTS, PRIVATE_FIELDS, type MemberEngine } from './engine';
import { journalLock } from './journalLock';
import { stableId } from './uuid';

export class ImportError extends Error {}

export type Encrypt = (plain: string) => Promise<string>;

export interface DaymarkImportPlan {
  /** Ops to commit, parents before children; the profile upsert (if any) is last. */
  ops: Op[];
  /** Records per table that will be written (the profile is not counted). */
  counts: Record<string, number>;
  /** Records left out (deleted, invalid, orphaned or duplicates). */
  skipped: number;
  /** Profile settings that will be applied to the member, or null. */
  profile: Record<string, unknown> | null;
  exportedAt: string | null;
}

type Row = Record<string, unknown>;

/** Order matters: habits before their completions, routines before sessions. */
const ORDER: TableName[] = [
  'habits', 'habit_completions', 'plans', 'gratitude_entries', 'journal_entries', 'daily_checkins',
  'workout_routines', 'workout_sessions', 'xp_events', 'achievements',
];
const KNOWN = new Set<string>(['profiles', ...ORDER]);
const PROFILE_FIELDS = [
  'display_name', 'tz_mode', 'timezone', 'week_start', 'theme', 'date_format', 'time_format',
  'gamification_enabled', 'weekly_goal_days', 'reminders', 'prompts', 'onboarding',
];
const TIME_COLUMNS = new Set(['reminder_time', 'start_time', 'end_time']);
const TIMESTAMP_COLUMNS = new Set([
  'created_at', 'updated_at', 'completed_at', 'archived_at', 'finished_at', 'morning_completed_at', 'evening_completed_at',
]);
const DATE_COLUMNS = new Set(['local_date', 'plan_date', 'start_date', 'recurrence_until', 'earned_on']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

/** Required non-empty text / date per table, plus allowed values. */
const REQUIRED: Partial<Record<TableName, string[]>> = {
  habits: ['name'],
  habit_completions: ['habit_id', 'local_date'],
  plans: ['title', 'plan_date'],
  gratitude_entries: ['local_date'],
  journal_entries: ['local_date'],
  daily_checkins: ['local_date'],
  xp_events: ['event_key', 'local_date'],
  achievements: ['key', 'earned_on'],
  workout_routines: ['name'],
  workout_sessions: ['local_date'],
};
const ALLOWED: Partial<Record<TableName, Record<string, readonly string[]>>> = {
  habit_completions: { status: ['done', 'skipped', 'progress'] },
  plans: { kind: ['task', 'appointment', 'event', 'goal', 'deadline', 'note', 'reminder'], status: ['open', 'done'] },
  xp_events: { kind: ['habit', 'gratitude', 'journal', 'checkin_morning', 'checkin_evening', 'plan', 'weekly_goal', 'milestone', 'workout'] },
};

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Parse the text of an export file. Throws ImportError with a readable message. */
export function parseDaymarkExport(text: string): { tables: Partial<Record<TableName, Row[]>>; exportedAt: string | null } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  const tables = (data as { tables?: unknown } | null)?.tables;
  if (!tables || typeof tables !== 'object' || Array.isArray(tables)) {
    throw new ImportError('This is not a Daymark export (no "tables" found).');
  }
  const out: Partial<Record<TableName, Row[]>> = {};
  for (const [name, rows] of Object.entries(tables as Record<string, unknown>)) {
    if (!KNOWN.has(name) || !Array.isArray(rows)) continue;
    out[name as TableName] = rows.filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r));
  }
  if (Object.keys(out).length === 0) throw new ImportError('The file does not contain any Daymark data.');
  return { tables: out, exportedAt: str((data as { exportedAt?: unknown }).exportedAt) };
}

/** Convert one value to Rumah's shape. `undefined` = leave the field out (null / empty / invalid). */
function convert(table: TableName, col: string, v: unknown): unknown {
  if (v === null || v === undefined) return undefined;
  if (NUMERIC_FIELDS[table]?.includes(col)) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  }
  if (BOOLEAN_FIELDS[table]?.includes(col)) {
    if (typeof v === 'boolean') return v;
    if (v === 1 || v === '1' || v === 'true' || v === 'TRUE') return true;
    if (v === 0 || v === '0' || v === 'false' || v === 'FALSE') return false;
    return undefined;
  }
  if (JSON_FIELDS[table]?.includes(col)) {
    if (typeof v === 'string') {
      try {
        const parsed: unknown = JSON.parse(v);
        return parsed !== null && typeof parsed === 'object' ? parsed : undefined;
      } catch {
        return undefined;
      }
    }
    return typeof v === 'object' ? v : undefined;
  }
  if (typeof v !== 'string') return typeof v === 'number' ? String(v) : undefined;
  if (v === '') return undefined;
  if (TIME_COLUMNS.has(col)) {
    const t = v.slice(0, 5);
    return TIME_RE.test(t) ? t : undefined;
  }
  if (TIMESTAMP_COLUMNS.has(col)) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? undefined : new Date(t).toISOString();
  }
  if (DATE_COLUMNS.has(col)) {
    const d = v.slice(0, 10);
    return DATE_RE.test(d) ? d : undefined;
  }
  return v;
}

/** Keep known columns, convert and validate. Returns null when the row is not valid. */
function clean(table: TableName, row: Row): Row | null {
  const out: Row = {};
  const cols = [...Object.keys(DEFAULTS[table]), 'created_at', 'updated_at'];
  for (const c of cols) {
    const v = convert(table, c, row[c]);
    if (v !== undefined) out[c] = v;
  }
  for (const c of REQUIRED[table] ?? []) {
    const v = out[c];
    if (typeof v !== 'string' || v.trim() === '') return null;
  }
  for (const [c, allowed] of Object.entries(ALLOWED[table] ?? {})) {
    if (out[c] !== undefined && !allowed.includes(String(out[c]))) return null;
  }
  return out;
}

function hasPrivateText(table: TableName, row: Row): boolean {
  return (PRIVATE_FIELDS[table] ?? []).some((f) => typeof row[f] === 'string' && row[f] !== '');
}

/**
 * Plan an import for `memberId`. Pass `encrypt` (the member's unlocked journal key, see
 * `importEncrypter`) when the file may contain journal, gratitude or check-in text; without it
 * such a file is refused with an ImportError that asks for the journal passcode.
 */
export async function planDaymarkImport(
  text: string,
  memberId: string,
  opts: { encrypt?: Encrypt; now?: () => Date } = {},
): Promise<DaymarkImportPlan> {
  const { tables, exportedAt } = parseDaymarkExport(text);
  const now = (opts.now?.() ?? new Date()).toISOString();
  const rows: { table: TableName; id: string; fields: Row }[] = [];
  const counts: Record<string, number> = {};
  let skipped = 0;

  const imported = (table: string, oldId: string) => stableId(memberId, 'import', table, oldId);
  const oldUserOf = (r: Row) => str(r.user_id);

  // --- id maps for records other rows refer to ---------------------------------
  const habitMap = new Map<string, string>();
  for (const r of tables.habits ?? []) {
    const id = str(r.id);
    if (id && !r.deleted_at) habitMap.set(id, imported('habits', id));
  }
  const mapHabit = (old: string) => habitMap.get(old) ?? imported('habits', old);

  const mapSeries = (old: string) => imported('plans', old);
  const planMap = new Map<string, string>();
  for (const r of tables.plans ?? []) {
    const id = str(r.id);
    if (!id) continue;
    const series = str(r.series_id), date = str(r.plan_date), oldUid = oldUserOf(r);
    // A follow-up occurrence of a repeating task: keep it findable by setPlanDone for this member.
    if (series && date && oldUid && id === stableId(oldUid, 'plan-next', series, date)) {
      planMap.set(id, stableId(memberId, 'plan-next', mapSeries(series), date));
    } else planMap.set(id, imported('plans', id));
  }
  const mapPlan = (old: string) => planMap.get(old) ?? imported('plans', old);

  const routineMap = new Map<string, string>();
  for (const r of tables.workout_routines ?? []) {
    const id = str(r.id);
    if (id && !r.deleted_at) routineMap.set(id, imported('workout_routines', id));
  }
  const mapSession = (old: string) => imported('workout_sessions', old);

  const seen = new Set<string>();
  for (const table of ORDER) {
    for (const raw of tables[table] ?? []) {
      if (raw.deleted_at) {
        skipped++;
        continue;
      }
      const oldId = str(raw.id);
      const row: Row = { ...raw };
      let id: string | null = null;

      switch (table) {
        case 'habits':
          id = oldId && mapHabit(oldId);
          break;
        case 'journal_entries':
          id = oldId && imported(table, oldId);
          break;
        case 'workout_routines':
          id = (oldId && routineMap.get(oldId)) || null;
          break;
        case 'workout_sessions': {
          id = oldId && mapSession(oldId);
          const rid = str(row.routine_id);
          row.routine_id = rid ? routineMap.get(rid) ?? null : null; // a routine not in the file is unlinked
          break;
        }
        case 'plans':
          id = oldId && mapPlan(oldId);
          if (str(row.series_id)) row.series_id = mapSeries(row.series_id as string);
          break;
        case 'habit_completions': {
          const h = str(row.habit_id), d = str(row.local_date);
          if (!h || !d || !habitMap.has(h)) break; // its habit is not in the file
          row.habit_id = mapHabit(h);
          id = stableId(memberId, 'completion', row.habit_id as string, d.slice(0, 10));
          break;
        }
        case 'gratitude_entries': {
          const d = str(row.local_date);
          id = d && stableId(memberId, 'gratitude', d.slice(0, 10));
          break;
        }
        case 'daily_checkins': {
          const d = str(row.local_date);
          id = d && stableId(memberId, 'checkin', d.slice(0, 10));
          break;
        }
        case 'xp_events': {
          let key = str(row.event_key);
          if (!key) break;
          const hm = /^habit:([^:]+):(.+)$/.exec(key);
          const pm = /^plan:(.+)$/.exec(key);
          const wm = /^workout:(.+)$/.exec(key);
          if (hm) key = `habit:${mapHabit(hm[1]!)}:${hm[2]}`;
          else if (pm) key = `plan:${mapPlan(pm[1]!)}`;
          else if (wm) key = `workout:${mapSession(wm[1]!)}`;
          row.event_key = key;
          id = stableId(memberId, 'xp', key);
          break;
        }
        case 'achievements': {
          const k = str(row.key);
          id = k && stableId(memberId, 'achievement', k);
          break;
        }
        default:
          break;
      }

      const fields = id ? clean(table, row) : null;
      if (!id || !fields || seen.has(`${table}:${id}`)) {
        skipped++;
        continue;
      }
      seen.add(`${table}:${id}`);
      rows.push({ table, id, fields });
      counts[table] = (counts[table] ?? 0) + 1;
    }
  }

  // --- private text: encrypt, or refuse --------------------------------------
  if (rows.some((r) => hasPrivateText(r.table, r.fields))) {
    const encrypt = opts.encrypt;
    if (!encrypt) {
      throw new ImportError(
        'This file has journal, gratitude or check-in notes. They are private, so set or unlock your journal passcode first (Me > Journal), then import again.',
      );
    }
    for (const r of rows) {
      for (const f of PRIVATE_FIELDS[r.table] ?? []) {
        const v = r.fields[f];
        if (typeof v === 'string' && v !== '') r.fields[f] = await encrypt(v);
      }
    }
  }

  const ops: Op[] = rows.map(({ table, id, fields }) => ({
    t: 'upsert',
    table,
    row: { created_at: now, ...fields, id, user_id: memberId, updated_at: now, version: 1 },
  }));

  // --- profile -----------------------------------------------------------------
  let profile: Row | null = null;
  const p = (tables.profiles ?? []).find((r) => !r.deleted_at);
  if (p) {
    const picked: Row = {};
    for (const k of PROFILE_FIELDS) {
      const v = convert('profiles', k, p[k]);
      if (v !== undefined) picked[k] = v;
    }
    if (typeof picked.week_start === 'number' && ![0, 1, 6].includes(picked.week_start)) delete picked.week_start;
    if (typeof picked.weekly_goal_days === 'number' && (picked.weekly_goal_days < 1 || picked.weekly_goal_days > 7)) {
      delete picked.weekly_goal_days;
    }
    if (Object.keys(picked).length) {
      profile = picked;
      ops.push({ t: 'upsert', table: 'profiles', row: { ...picked, id: memberId, updated_at: now } });
    }
  }

  return { ops, counts, skipped, profile, exportedAt };
}

/**
 * The encrypt function to pass to planDaymarkImport for this member: only when they have a
 * journal passcode AND it is unlocked right now. Otherwise undefined (the import then refuses
 * files with private text).
 */
export function importEncrypter(engine: MemberEngine): Encrypt | undefined {
  const vault = engine.vault;
  if (!journalLock(engine) || !vault?.unlocked()) return undefined;
  return (plain) => vault.encrypt(plain);
}

export const IMPORT_LABELS: Record<string, string> = {
  profiles: 'settings', habits: 'habits', habit_completions: 'habit check-ins', plans: 'to-dos',
  gratitude_entries: 'gratitude entries', journal_entries: 'journal entries', daily_checkins: 'daily check-ins',
  xp_events: 'XP events', achievements: 'badges', workout_routines: 'workout routines', workout_sessions: 'workouts',
};
