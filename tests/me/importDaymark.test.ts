import { describe, expect, it } from 'vitest';
import { ImportError, importEncrypter, parseDaymarkExport, planDaymarkImport } from '@/lib/me/importDaymark';
import { stableId } from '@/lib/me/uuid';
import { checkinId, completionId, gratitudeId } from '@/lib/me/actions';
import { decryptText, isEnc } from '@/lib/me/journalCrypto';
import { setJournalPasscode } from '@/lib/me/journalLock';
import type { Op } from '@/lib/types';
import { FakeStore, makeDevice, testKey } from './helpers/fakeDevice';

const OLD = '11111111-1111-4111-8111-111111111111';
const NEW = 'member-new';
const H = 'aaaaaaaa-0000-4000-8000-000000000001';
const P = 'bbbbbbbb-0000-4000-8000-000000000001';
const J = 'dddddddd-0000-4000-8000-000000000001';
const R = 'cccccccc-0000-4000-8000-000000000001';
const S = 'ffffffff-0000-4000-8000-000000000001';
const meta = { id: 'x', user_id: OLD, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', version: 3, deleted_at: null };
const NOW = () => new Date('2026-12-17T00:00:00Z');

function buildJson(tables: Record<string, unknown[]>) {
  return JSON.stringify({ app: 'Daymark', exportedAt: '2026-03-05T00:00:00Z', format: 1, tables }, null, 2);
}

function sample({ privateText = true } = {}) {
  const nextDate = '2026-03-02';
  const nextId = stableId(OLD, 'plan-next', P, nextDate);
  return buildJson({
    profiles: [{ ...meta, id: OLD, display_name: 'Syamim', tz_mode: 'fixed', timezone: 'Asia/Kuala_Lumpur', week_start: 1, theme: 'dark', date_format: 'dmy', time_format: '24h', gamification_enabled: true, weekly_goal_days: 4, reminders: {}, prompts: {}, onboarding: { done: true } }],
    habits: [
      { ...meta, id: H, name: 'Read', description: null, category: 'learning', icon: 'book', color: '#336699', frequency_type: 'daily', weekdays: [], weekly_target: null, target_value: null, target_unit: null, reminder_time: '07:30:00', start_date: '2026-01-01', archived_at: null, sort_order: 0 },
      { ...meta, id: 'aaaaaaaa-0000-4000-8000-000000000009', name: 'deleted', deleted_at: '2026-02-01T00:00:00Z' },
    ],
    habit_completions: [
      { ...meta, id: stableId(OLD, 'completion', H, '2026-03-01'), habit_id: H, local_date: '2026-03-01', status: 'done', value: null, note: 'good', extra_column: 1 },
      { ...meta, id: 'eeeeeeee-0000-4000-8000-000000000001', habit_id: 'aaaaaaaa-0000-4000-8000-000000000099', local_date: '2026-03-01', status: 'done' },
    ],
    plans: [
      { ...meta, id: P, title: 'Gym', notes: null, kind: 'task', plan_date: '2026-03-01', all_day: false, start_time: '18:00:00', end_time: null, priority: 1, category: null, status: 'done', completed_at: '2026-03-01T19:00:00+08:00', recurrence: 'daily', recurrence_until: null, series_id: P },
      { ...meta, id: nextId, title: 'Gym', notes: null, kind: 'task', plan_date: nextDate, all_day: 0, start_time: '18:00', end_time: null, priority: '1', category: null, status: 'open', completed_at: null, recurrence: 'daily', recurrence_until: null, series_id: P },
    ],
    gratitude_entries: privateText
      ? [{ ...meta, id: stableId(OLD, 'gratitude', '2026-03-01'), local_date: '2026-03-01', grateful_1: 'Coffee', grateful_2: null, grateful_3: null, person: null, happy_moment: null, learned: null, achievement: null, free_text: null }]
      : [],
    journal_entries: privateText ? [{ ...meta, id: J, local_date: '2026-03-01', title: 'Day', body: 'Hello', mood: 4 }] : [],
    daily_checkins: [{ ...meta, id: stableId(OLD, 'checkin', '2026-03-01'), local_date: '2026-03-01', morning_mood: 3, morning_priority: privateText ? 'Ship' : null, morning_meaningful: null, morning_remember: null, morning_completed_at: '2026-03-01T01:00:00Z', evening_mood: null, evening_went_well: null, evening_improve: null, evening_tomorrow: null, evening_completed_at: null }],
    workout_routines: [{ ...meta, id: R, name: 'Push pull', active: 1, days: JSON.stringify({ list: [{ key: 'a', name: 'A', exercises: ['bench-press'] }] }) }],
    workout_sessions: [
      { ...meta, id: S, local_date: '2026-03-01', title: 'Push', routine_id: R, day_key: 'a', log: { list: [] }, note: null, duration_min: 45, finished_at: '2026-03-01T12:00:00Z' },
      { ...meta, id: 'ffffffff-0000-4000-8000-000000000002', local_date: '2026-03-02', title: 'Solo', routine_id: 'missing-routine', day_key: null, log: {}, note: null, duration_min: null, finished_at: null },
    ],
    xp_events: [
      { ...meta, id: 'x1', event_key: `habit:${H}:2026-03-01`, kind: 'habit', xp: 10, local_date: '2026-03-01' },
      { ...meta, id: 'x2', event_key: `plan:${P}`, kind: 'plan', xp: 5, local_date: '2026-03-01' },
      { ...meta, id: 'x3', event_key: 'gratitude:2026-03-01', kind: 'gratitude', xp: 10, local_date: '2026-03-01' },
      { ...meta, id: 'x4', event_key: `workout:${S}`, kind: 'workout', xp: 20, local_date: '2026-03-01' },
    ],
    achievements: [{ ...meta, id: 'a1', key: 'first_habit', earned_on: '2026-03-01' }],
    unknown_table: [{ id: 'z' }],
  });
}

type Upsert = Extract<Op, { t: 'upsert' }>;
const upserts = (ops: Op[], table: string) => ops.filter((o): o is Upsert => o.t === 'upsert' && o.table === table).map((o) => o.row);
const fakeEncrypt = async (s: string) => `enc1.fake.${Buffer.from(s).toString('base64')}`;

describe('parseDaymarkExport', () => {
  it('rejects files that are not Daymark exports', () => {
    expect(() => parseDaymarkExport('nope')).toThrow(ImportError);
    expect(() => parseDaymarkExport('{"foo":1}')).toThrow(ImportError);
    expect(() => parseDaymarkExport('{"tables":{"other":[]}}')).toThrow(ImportError);
  });
});

describe('planDaymarkImport', () => {
  it('rewrites ids for the member so later edits hit the same records', async () => {
    const plan = await planDaymarkImport(sample(), NEW, { encrypt: fakeEncrypt, now: NOW });
    const habits = upserts(plan.ops, 'habits');
    const newH = habits[0]!.id;
    expect(newH).toBe(stableId(NEW, 'import', 'habits', H));
    expect(habits[0]).toMatchObject({ user_id: NEW, name: 'Read', reminder_time: '07:30', category: 'learning', created_at: '2026-01-01T00:00:00.000Z' });
    expect(habits[0]).not.toHaveProperty('description');     // null -> omitted
    expect(habits[0]).not.toHaveProperty('deleted_at');

    const c = upserts(plan.ops, 'habit_completions');
    expect(c).toHaveLength(1);                               // the orphan (unknown habit) is skipped
    expect(c[0]!.id).toBe(completionId({ userId: NEW }, newH, '2026-03-01'));
    expect(c[0]).toMatchObject({ habit_id: newH, note: 'good', user_id: NEW });
    expect(c[0]).not.toHaveProperty('extra_column');

    expect(upserts(plan.ops, 'gratitude_entries')[0]!.id).toBe(gratitudeId({ userId: NEW }, '2026-03-01'));
    expect(upserts(plan.ops, 'daily_checkins')[0]!.id).toBe(checkinId({ userId: NEW }, '2026-03-01'));
    expect(upserts(plan.ops, 'achievements')[0]!.id).toBe(stableId(NEW, 'achievement', 'first_habit'));

    const plans = upserts(plan.ops, 'plans');
    const series = stableId(NEW, 'import', 'plans', P);
    expect(plans[0]!.id).toBe(series);
    expect(plans[0]).toMatchObject({ series_id: series, start_time: '18:00', completed_at: '2026-03-01T11:00:00.000Z', all_day: false, priority: 1 });
    expect(plans[1]!.id).toBe(stableId(NEW, 'plan-next', series, '2026-03-02'));
    expect(plans[1]).toMatchObject({ all_day: false, priority: 1 });

    const routine = upserts(plan.ops, 'workout_routines')[0]!;
    expect(routine).toMatchObject({ id: stableId(NEW, 'import', 'workout_routines', R), active: true });
    expect(routine.days).toEqual({ list: [{ key: 'a', name: 'A', exercises: ['bench-press'] }] });
    const sessions = upserts(plan.ops, 'workout_sessions');
    const newS = stableId(NEW, 'import', 'workout_sessions', S);
    expect(sessions[0]).toMatchObject({ id: newS, routine_id: routine.id, duration_min: 45 });
    expect(sessions[1]).not.toHaveProperty('routine_id');    // routine not in the file -> unlinked

    const keys = upserts(plan.ops, 'xp_events').map((r) => r.event_key);
    expect(keys).toEqual([`habit:${newH}:2026-03-01`, `plan:${series}`, 'gratitude:2026-03-01', `workout:${newS}`]);
    expect(upserts(plan.ops, 'xp_events')[0]!.id).toBe(stableId(NEW, 'xp', `habit:${newH}:2026-03-01`));

    expect(plan.profile).toMatchObject({ display_name: 'Syamim', timezone: 'Asia/Kuala_Lumpur', theme: 'dark', weekly_goal_days: 4, onboarding: { done: true } });
    const prof = upserts(plan.ops, 'profiles');
    expect(prof).toHaveLength(1);
    expect(prof[0]).toMatchObject({ id: NEW, display_name: 'Syamim' });
    expect(plan.ops[plan.ops.length - 1]).toMatchObject({ table: 'profiles' });

    expect(plan.skipped).toBe(2);                            // deleted habit + orphan completion
    expect(plan.counts).toMatchObject({ habits: 1, habit_completions: 1, plans: 2, xp_events: 4, workout_sessions: 2, journal_entries: 1 });
    expect(plan.exportedAt).toBe('2026-03-05T00:00:00Z');
  });

  it('encrypts journal, gratitude and check-in text and keeps moods and dates plain', async () => {
    const plan = await planDaymarkImport(sample(), NEW, { encrypt: fakeEncrypt, now: NOW });
    const j = upserts(plan.ops, 'journal_entries')[0]!;
    expect(isEnc(j.title)).toBe(true);
    expect(isEnc(j.body)).toBe(true);
    expect(j).toMatchObject({ mood: 4, local_date: '2026-03-01' });
    expect(isEnc(upserts(plan.ops, 'gratitude_entries')[0]!.grateful_1)).toBe(true);
    const ci = upserts(plan.ops, 'daily_checkins')[0]!;
    expect(isEnc(ci.morning_priority)).toBe(true);
    expect(ci).toMatchObject({ morning_mood: 3, morning_completed_at: '2026-03-01T01:00:00.000Z' });
    expect(JSON.stringify(plan.ops)).not.toContain('Hello');
    expect(JSON.stringify(plan.ops)).not.toContain('Coffee');
  });

  it('refuses private text without the journal key, but imports files without it', async () => {
    await expect(planDaymarkImport(sample(), NEW)).rejects.toThrow(/journal passcode/);
    const plan = await planDaymarkImport(sample({ privateText: false }), NEW);
    expect(plan.counts.habits).toBe(1);
    expect(upserts(plan.ops, 'daily_checkins')[0]).toMatchObject({ morning_mood: 3 });
  });

  it('is deterministic: importing twice gives the same ids, and ids differ per member', async () => {
    const ids = async (m: string) => (await planDaymarkImport(sample(), m, { encrypt: fakeEncrypt })).ops.map((o) => (o.t === 'upsert' ? o.row.id : o.id));
    expect(await ids(NEW)).toEqual(await ids(NEW));
    expect((await ids(NEW))[0]).not.toBe((await ids('someone-else'))[0]);
  });

  it('skips invalid rows instead of failing the whole import', async () => {
    const text = buildJson({
      habits: [{ id: H, name: '' }, { id: P, name: 'Ok', frequency_type: 'daily' }],
      plans: [{ id: 'p1', title: 'Bad kind', kind: 'party', plan_date: '2026-01-01' }, { id: 'p2', title: 'No date' }],
    });
    const plan = await planDaymarkImport(text, NEW);
    expect(plan.ops).toHaveLength(1);
    expect(plan.skipped).toBe(3);
    expect(plan.profile).toBeNull();
  });
});

describe('import through MemberEngine', () => {
  it('imported rows show up for the member, private text unlocks with their key, re-import changes nothing', async () => {
    const store = new FakeStore();
    const dev = await makeDevice(store, { user: NEW, locked: true });
    expect(importEncrypter(dev.engine)).toBeUndefined();     // no passcode yet
    await setJournalPasscode(dev.engine, 'my-journal-pass');
    const encrypt = importEncrypter(dev.engine);
    expect(encrypt).toBeDefined();

    const plan = await planDaymarkImport(sample(), NEW, { encrypt });
    store.commit(plan.ops);
    expect(dev.engine.rows('habits')).toHaveLength(1);
    expect(dev.engine.rows('xp_events')).toHaveLength(4);
    expect(dev.engine.get('profiles', NEW)).toMatchObject({ display_name: 'Syamim', journal_lock: expect.any(String) });

    const stored = store.raw('journal_entries')[0]!;
    expect(isEnc(stored.body)).toBe(true);
    await expect(decryptText(await testKey(), String(stored.body))).rejects.toThrow(); // not some other key
    const jid = String(stored.id);
    dev.engine.get('journal_entries', jid);
    await dev.vault.settle();
    expect(dev.engine.get('journal_entries', jid)).toMatchObject({ body: 'Hello', title: 'Day', mood: 4 });

    // the engine computes the same completion id when the habit is ticked again
    const h = dev.engine.rows('habits')[0]!;
    expect(dev.engine.get('habit_completions', completionId({ userId: NEW }, h.id, '2026-03-01'))).toBeTruthy();

    const before = store.raw('habits').length + store.raw('xp_events').length + store.raw('journal_entries').length;
    store.commit((await planDaymarkImport(sample(), NEW, { encrypt })).ops);
    expect(store.raw('habits').length + store.raw('xp_events').length + store.raw('journal_entries').length).toBe(before);
  });
});
