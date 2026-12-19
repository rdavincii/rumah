import { describe, it, expect } from 'vitest';
import { matchHabit, routeQuickText } from '@/lib/me/quickRoute';
import { parseQuickLog } from '@/lib/food/parser';
import type { Habit } from '@/lib/me/db';

const TODAY = '2026-10-22';
const habit = (name: string, o: Partial<Habit> = {}): Habit => ({
  id: name.toLowerCase().replace(/\s+/g, '-'), user_id: 'u', name, description: null, category: 'health', icon: 'circle', color: null,
  frequency_type: 'daily', weekdays: [], weekly_target: null, target_value: null, target_unit: null, reminder_time: null,
  start_date: '2026-01-01', archived_at: null, sort_order: 1, created_at: '', updated_at: '', deleted_at: null, version: 1, ...o,
} as Habit);
const HABITS = [
  habit('Drink water', { target_value: 2, target_unit: 'L' }),
  habit('Yoga'),
  habit('Read', { target_value: 20, target_unit: 'pages' }),
  habit('Morning skincare'),
  habit('Meditate'),
  habit('Old habit', { archived_at: '2026-01-02T00:00:00Z' }),
];
const opts = { habits: HABITS, today: TODAY, parseFood: (t: string) => parseQuickLog(t, { now: Date.parse('2026-10-22T05:00:00Z'), tz: 'Asia/Kuala_Lumpur' }) };
const kind = (t: string) => routeQuickText(t, opts).kind;

describe('habit ticks', () => {
  it('"did yoga" ticks Yoga', () => {
    const r = routeQuickText('did yoga', opts);
    expect(r.kind).toBe('habit');
    if (r.kind === 'habit') { expect(r.habit.name).toBe('Yoga'); expect(r.amount).toBeNull(); expect(r.label).toMatch(/Tick “Yoga”/); }
  });
  it('"drank water 2" adds two glasses (0.5 L) to the water habit', () => {
    const r = routeQuickText('drank water 2', { ...opts, currentValue: () => 1 });
    expect(r.kind).toBe('habit');
    if (r.kind === 'habit') { expect(r.habit.name).toBe('Drink water'); expect(r.amount).toBe(0.5); expect(r.label).toMatch(/1\.5 \/ 2 L/); }
  });
  it('litres and ml are converted to the habit unit', () => {
    expect(matchHabit('drank 500ml water', HABITS, TODAY)?.amount).toBe(0.5);
    expect(matchHabit('drank 1.5 l of water', HABITS, TODAY)?.amount).toBe(1.5);
    expect(matchHabit('drank a glass of water', HABITS, TODAY)?.amount).toBe(0.25);
  });
  it('the habit name alone, with a number', () => {
    const r = matchHabit('read 12 pages', HABITS, TODAY);
    expect(r?.habit.name).toBe('Read');
    expect(r?.amount).toBe(12);
    expect(matchHabit('yoga', HABITS, TODAY)?.habit.name).toBe('Yoga');
  });
  it('past-tense verbs that are the habit', () => {
    expect(matchHabit('meditated', HABITS, TODAY)?.habit.name).toBe('Meditate');
    expect(matchHabit('did morning skincare', HABITS, TODAY)?.habit.name).toBe('Morning skincare');
  });
  it('yesterday back-dates', () => {
    expect(matchHabit('did yoga yesterday', HABITS, TODAY)?.date).toBe('2026-10-21');
  });
  it('archived habits and loose words do not match', () => {
    expect(matchHabit('did old habit', HABITS, TODAY)).toBeNull();
    expect(matchHabit('had tea', HABITS, TODAY)).toBeNull();
    expect(matchHabit('yoga mat for Sarah', HABITS, TODAY)).toBeNull();
  });
});

describe('food and spend', () => {
  it('a price means food / spend', () => {
    const r = routeQuickText('nasi lemak rm5', opts);
    expect(r.kind).toBe('food');
    if (r.kind === 'food') { expect(r.drafts.length).toBeGreaterThan(0); expect(r.label).toMatch(/RM 5\.00/); }
    expect(kind('petrol 50.00')).toBe('food');
  });
  it('eaten things go to food', () => {
    expect(kind('had nasi lemak for breakfast')).toBe('food');
    expect(kind('ate roti canai')).toBe('food');
  });
  it('water with a habit is a habit, not a drink', () => {
    expect(kind('drank water 2')).toBe('habit');
  });
  it('a price wins over a habit name', () => {
    expect(kind('yoga class rm40')).toBe('food');
  });
});

describe('to-dos', () => {
  it('future things are to-dos', () => {
    const r = routeQuickText('call mum tomorrow at 7pm', opts);
    expect(r.kind).toBe('plan');
    if (r.kind === 'plan') { expect(r.parsed.title.toLowerCase()).toContain('call mum'); expect(r.parsed.date).toBe('2026-10-23'); }
    expect(kind('lunch with Ali tomorrow')).toBe('plan');
    expect(kind('buy milk')).toBe('plan');
    expect(kind('yoga tomorrow')).toBe('plan');
  });
  it('anything else is a to-do', () => {
    expect(kind('renew passport')).toBe('plan');
    expect(kind('submit report')).toBe('plan');
  });
  it('empty text does nothing', () => {
    expect(kind('   ')).toBe('empty');
  });
  it('without a food parser it never routes to food', () => {
    expect(routeQuickText('nasi lemak rm5', { habits: HABITS, today: TODAY }).kind).toBe('plan');
  });
});
