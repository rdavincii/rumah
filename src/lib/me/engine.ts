/**
 * MemberEngine: Daymark's data-engine API (rows / get / upsert / remove) on top of Rumah's store.
 *
 *  - Every row belongs to one household member (user_id = member id; profiles use id = member id).
 *  - Reads are filtered to that member, hide soft-deleted rows and fill Daymark's null defaults
 *    (empty Sheet cells come back missing).
 *  - Writes become Rumah ops through store.commit (null -> '' so the field is cleared).
 *  - Private journal text is encrypted before it is committed (see vault.ts). Until the cipher is
 *    ready the plain text lives only in memory (an overlay), never in the store or the Sheet.
 */
import type { Op, Tables } from '@/lib/types';
import { uuid } from './uuid';
import type { TableMap, TableName } from './db';
import { isEnc } from './journalCrypto';
import { LOCKED_TEXT, type MemberVault } from './vault';

export type AnyRow = Record<string, unknown> & { id: string };

export interface StoreLike {
  getState(): { tables: Tables };
  subscribe(fn: () => void): () => void;
  commit(ops: Op[]): void;
}

/** Free-text fields that are encrypted with the member's journal passcode. */
export const PRIVATE_FIELDS: Partial<Record<TableName, readonly string[]>> = {
  journal_entries: ['title', 'body'],
  gratitude_entries: ['grateful_1', 'grateful_2', 'grateful_3', 'person', 'happy_moment', 'learned', 'achievement', 'free_text'],
  daily_checkins: ['morning_priority', 'morning_meaningful', 'morning_remember', 'evening_went_well', 'evening_improve', 'evening_tomorrow'],
};
export const PRIVATE_TABLES = Object.keys(PRIVATE_FIELDS) as TableName[];

export const PROFILE_DEFAULTS = {
  display_name: 'Friend', tz_mode: 'auto', timezone: 'UTC', week_start: 1, theme: 'system', date_format: 'auto', time_format: 'auto',
  gamification_enabled: true, weekly_goal_days: 5, reminders: {}, prompts: {}, onboarding: {}, journal_lock: null,
} as const;

const BASE_DEFAULTS = { deleted_at: null, version: 0, created_at: '', updated_at: '' };

/** Daymark's defaults for fields that may be missing in the Sheet. Functions give fresh objects. */
export const DEFAULTS: Record<TableName, Record<string, unknown>> = {
  profiles: PROFILE_DEFAULTS,
  habits: {
    name: '', description: null, category: 'custom', icon: 'sparkles', color: null, frequency_type: 'daily', weekdays: [],
    weekly_target: null, target_value: null, target_unit: null, reminder_time: null, start_date: '', archived_at: null, sort_order: 0,
  },
  habit_completions: { habit_id: '', local_date: '', status: 'done', value: null, note: null },
  plans: {
    title: '', notes: null, kind: 'task', plan_date: '', all_day: false, start_time: null, end_time: null, priority: 0, category: null,
    status: 'open', completed_at: null, recurrence: null, recurrence_until: null, series_id: null,
  },
  gratitude_entries: {
    local_date: '', grateful_1: null, grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null,
  },
  journal_entries: { local_date: '', title: '', body: '', mood: null },
  daily_checkins: {
    local_date: '', morning_mood: null, morning_priority: null, morning_meaningful: null, morning_remember: null, morning_completed_at: null,
    evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null,
  },
  xp_events: { event_key: '', kind: 'habit', xp: 0, local_date: '' },
  achievements: { key: '', earned_on: '' },
  workout_routines: { name: '', active: false, days: {} },
  workout_sessions: { local_date: '', title: '', routine_id: null, day_key: null, log: {}, note: null, duration_min: null, finished_at: null },
};

const APPEND_ONLY: readonly TableName[] = ['xp_events', 'achievements'];
const SERVER_MANAGED = ['id', 'user_id', 'created_at', 'updated_at', 'version'];

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Fill missing fields with Daymark's defaults (fresh copies of objects / arrays). */
export function withDefaults(table: TableName, row: Record<string, unknown>): AnyRow {
  const out: Record<string, unknown> = { ...BASE_DEFAULTS };
  for (const [k, v] of Object.entries(DEFAULTS[table])) {
    const cur = row[k];
    out[k] = cur === undefined || cur === '' && v !== '' && typeof v !== 'string' ? (v && typeof v === 'object' ? structuredClone(v) : v) : cur;
  }
  for (const [k, v] of Object.entries(row)) if (!(k in out) || (v !== undefined && !(k in DEFAULTS[table]))) out[k] = v;
  if (out.deleted_at === '') out.deleted_at = null;
  return out as AnyRow;
}

/** Convert a patch for Rumah's store: null/undefined clear the field (''). */
function toStore(v: unknown): unknown {
  return v === null || v === undefined ? '' : v;
}

type Listener = () => void;

export class MemberEngine {
  private cache = new Map<TableName, { src: unknown; ver: number; ov: number; out: readonly AnyRow[] }>();
  private overlay = new Map<string, Record<string, string>>();
  private overlayVer = 0;
  private chains = new Map<string, Promise<void>>();
  private listeners = new Set<Listener>();
  private unsubs: (() => void)[] = [];

  constructor(
    private store: StoreLike,
    readonly userId: string,
    private opts: { vault?: MemberVault; now?: () => Date; onError?: (msg: string) => void } = {},
  ) {}

  get vault(): MemberVault | undefined {
    return this.opts.vault;
  }

  private now() {
    return (this.opts.now ?? (() => new Date()))();
  }

  // ---------------------------------------------------------------- subscriptions
  subscribe = (l: Listener): (() => void) => {
    if (this.listeners.size === 0) {
      this.unsubs = [this.store.subscribe(this.emit)];
      if (this.opts.vault) this.unsubs.push(this.opts.vault.subscribe(this.emit));
    }
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
      if (this.listeners.size === 0) {
        this.unsubs.forEach((u) => u());
        this.unsubs = [];
      }
    };
  };
  private emit = () => this.listeners.forEach((l) => l());

  // ---------------------------------------------------------------- reading
  private source(table: TableName): readonly Record<string, unknown>[] {
    return (this.store.getState().tables[table] ?? []) as unknown as readonly Record<string, unknown>[];
  }

  private mine(table: TableName, r: Record<string, unknown>): boolean {
    return table === 'profiles' ? r.id === this.userId : r.user_id === this.userId;
  }

  /** This member's raw stored rows (ciphertext as stored, no defaults). */
  rawRows(table: TableName): Record<string, unknown>[] {
    return this.source(table).filter((r) => this.mine(table, r));
  }

  private present(table: TableName, raw: Record<string, unknown>): AnyRow {
    const row = withDefaults(table, raw);
    const fields = PRIVATE_FIELDS[table];
    if (fields) {
      const ov = this.overlay.get(`${table}:${row.id}`);
      const vault = this.opts.vault;
      for (const f of fields) {
        if (ov && f in ov) row[f] = ov[f];
        else if (isEnc(row[f])) row[f] = vault ? vault.reveal(row[f] as string) : LOCKED_TEXT;
      }
    }
    return row;
  }

  /** Live (not deleted) rows of this member. Array identity is stable until something changes. */
  rows<T extends TableName>(table: T): readonly TableMap[T][] {
    const src = this.source(table);
    const ver = this.opts.vault?.version ?? 0;
    const hit = this.cache.get(table);
    if (hit && hit.src === src && hit.ver === ver && hit.ov === this.overlayVer) return hit.out as unknown as readonly TableMap[T][];
    const out = src.filter((r) => this.mine(table, r) && !r.deleted_at).map((r) => this.present(table, r));
    this.cache.set(table, { src, ver, ov: this.overlayVer, out });
    return out as unknown as readonly TableMap[T][];
  }

  /** One row by id (including soft-deleted). The member's profile always exists (defaults until saved). */
  get<T extends TableName>(table: T, id: string): TableMap[T] | undefined {
    const raw = this.source(table).find((r) => r.id === id && this.mine(table, r));
    if (raw) return this.present(table, raw) as unknown as TableMap[T];
    if (table === 'profiles' && id === this.userId) return withDefaults('profiles', { id }) as unknown as TableMap[T];
    return undefined;
  }

  // ---------------------------------------------------------------- writing
  upsert<T extends TableName>(table: T, id: string, patch: Partial<TableMap[T]> | Record<string, unknown>, create?: Record<string, unknown>): TableMap[T] {
    const nowIso = this.now().toISOString();
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (!SERVER_MANAGED.includes(k) && v !== undefined) clean[k] = v;

    const raw = this.source(table).find((r) => r.id === id && this.mine(table, r));
    let next: Record<string, unknown>;
    let changed: Record<string, unknown>;
    if (!raw) {
      if (!create && table !== 'profiles') throw new Error(`Cannot create ${table} record without defaults.`);
      const base = table === 'profiles' ? { ...PROFILE_DEFAULTS, ...(create ?? {}) } : create!;
      next = {
        ...base, ...clean, id,
        ...(table === 'profiles' ? {} : { user_id: this.userId }),
        created_at: nowIso, updated_at: nowIso, version: 1,
      };
      changed = next;
    } else {
      if (APPEND_ONLY.includes(table)) return this.present(table, raw) as unknown as TableMap[T];
      const cur = this.present(table, raw);
      changed = {};
      for (const [k, v] of Object.entries(clean)) if (!deepEqual(cur[k], v)) changed[k] = v;
      if (Object.keys(changed).length === 0) return cur as unknown as TableMap[T];
      next = { ...cur, ...changed, updated_at: nowIso, version: Number(raw.version ?? 0) + 1 };
      changed = { ...changed, updated_at: nowIso, version: next.version };
    }

    // split off private text: it is committed only once encrypted
    const fields = PRIVATE_FIELDS[table];
    const secret: Record<string, string> = {};
    if (fields) {
      for (const f of fields) {
        const v = changed[f];
        if (typeof v === 'string' && v !== '' && v !== LOCKED_TEXT && !isEnc(v)) {
          secret[f] = v;
          delete changed[f];
        } else if (v === LOCKED_TEXT) {
          delete changed[f]; // never overwrite real text with the placeholder
        }
      }
      if (Object.keys(secret).length > 0 && !this.opts.vault?.unlocked()) throw new Error('Your journal is locked. Unlock it first.');
      const key = `${table}:${id}`;
      const ov = this.overlay.get(key);
      if (ov) {
        // a field cleared now must not come back when an older encryption finishes
        for (const f of fields) if (f in changed && !(f in secret)) delete ov[f];
      }
    }

    const row: Record<string, unknown> & { id: string } = { id };
    for (const [k, v] of Object.entries(changed)) if (k !== 'id') row[k] = toStore(v);
    if (Object.keys(secret).length > 0) {
      // keep the row's private columns empty until the cipher is ready
      this.overlay.set(`${table}:${id}`, { ...(this.overlay.get(`${table}:${id}`) ?? {}), ...secret });
      this.overlayVer++;
    }
    this.store.commit([{ t: 'upsert', table, row }]);
    if (Object.keys(secret).length > 0) this.seal(table, id, secret);
    return { ...this.present(table, { ...(raw ?? {}), ...next }) } as unknown as TableMap[T];
  }

  private seal(table: TableName, id: string, secret: Record<string, string>) {
    const vault = this.opts.vault!;
    const key = `${table}:${id}`;
    const prev = this.chains.get(key) ?? Promise.resolve();
    const job = prev.then(async () => {
      const enc: Record<string, string> = {};
      for (const [f, v] of Object.entries(secret)) enc[f] = await vault.encrypt(v);
      const ov = this.overlay.get(key);
      const live = this.source(table).find((r) => r.id === id && this.mine(table, r));
      const row: Record<string, unknown> & { id: string } = { id };
      for (const [f, c] of Object.entries(enc)) {
        // skip if the field was changed or cleared again while encrypting
        if (ov && ov[f] === secret[f]) {
          row[f] = c;
          delete ov[f];
        }
      }
      if (ov && Object.keys(ov).length === 0) this.overlay.delete(key);
      this.overlayVer++;
      if (live && Object.keys(row).length > 1) this.store.commit([{ t: 'upsert', table, row }]);
      else this.emit();
    }).catch((e) => {
      this.overlay.delete(key);
      this.overlayVer++;
      this.emit();
      this.opts.onError?.(e instanceof Error ? e.message : String(e));
    });
    this.chains.set(key, job);
    void job.finally(() => {
      if (this.chains.get(key) === job) this.chains.delete(key);
    });
  }

  /** Resolves when all pending encryptions have been committed. */
  async flush(): Promise<void> {
    while (this.chains.size > 0) await Promise.all([...this.chains.values()]);
  }

  /** Delete a row for good. */
  remove(table: TableName, id: string): void {
    if (APPEND_ONLY.includes(table)) throw new Error(`${table} records cannot be deleted.`);
    const raw = this.source(table).find((r) => r.id === id && this.mine(table, r));
    if (!raw) return;
    if (this.overlay.delete(`${table}:${id}`)) this.overlayVer++;
    this.store.commit([{ t: 'delete', table, id }]);
  }

  /** Commit ready-made ops (used to re-encrypt the journal in one batch). */
  commitRaw(ops: Op[]): void {
    this.store.commit(ops);
  }

  newId(): string {
    return uuid();
  }

  /** The whole household's tables (inventory etc.), read-only, for links such as skincare -> product usage. */
  householdTables(): Tables {
    return this.store.getState().tables;
  }

  // ---- drafts (unsaved journal text): memory only, so private words never touch storage unencrypted
  private drafts = new Map<string, string>();
  async getDraft(key: string): Promise<string | undefined> {
    return this.drafts.get(key);
  }
  async putDraft(key: string, value: string): Promise<void> {
    this.drafts.set(key, value);
  }
  async deleteDraft(key: string): Promise<void> {
    this.drafts.delete(key);
  }
  clearDrafts(): void {
    this.drafts.clear();
  }
}
