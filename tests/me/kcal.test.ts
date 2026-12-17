import { describe, it, expect, beforeEach } from 'vitest';
import { FakeServer, makeDevice, USER, type Device } from './helpers/fakeDevice';
import * as A from '@/lib/me/actions';
import { burnedKcalFrom, estimateKcal, memberWeightKg, savedKcal } from '@/lib/me/workout/kcal';
import { emptyTables } from '@/lib/types';

const TODAY = '2026-10-22';

describe('calorie estimate', () => {
  it('MET 5 x weight x hours', () => {
    expect(estimateKcal(60, 70)).toBe(350);
    expect(estimateKcal(30, 80)).toBe(200);
    expect(estimateKcal(null, 70)).toBe(0);
    expect(estimateKcal(45)).toBe(263); // default 70 kg
  });
  it('weight: latest weigh-in, then the food profile, then 70', () => {
    const t = emptyTables();
    expect(memberWeightKg(t, USER)).toBe(70);
    t.foodProfiles = [{ id: USER, currentWeightKg: 82 }];
    expect(memberWeightKg(t, USER)).toBe(82);
    t.weights = [{ id: 'a', memberId: USER, ts: 1, weightKg: 90 }, { id: 'b', memberId: USER, ts: 5, weightKg: 88 }, { id: 'c', memberId: 'x', ts: 9, weightKg: 50 }];
    expect(memberWeightKg(t, USER)).toBe(88);
  });
  it('reads a saved number, including 0', () => {
    expect(savedKcal({ exercises: [], kcal: 250 })).toBe(250);
    expect(savedKcal({ exercises: [], kcal: 0 })).toBe(0);
    expect(savedKcal({ exercises: [] })).toBeNull();
    expect(savedKcal(null)).toBeNull();
  });
});

describe('calories on workouts', () => {
  let server: FakeServer, dev: Device;
  const ctx = (): A.Ctx => ({ engine: dev.engine, userId: USER, today: TODAY, weekStart: 1, gamification: true, weeklyGoalDays: 5 });
  beforeEach(async () => { server = new FakeServer(); dev = await makeDevice(server); });

  const logged = () => A.startWorkout(ctx(), { title: 'Push', exercises: [{ ex: 'bench-press', sets: [{ reps: 8, kg: 40 }] }] });

  it('finished workouts count, estimated from the duration, and an edited number wins', () => {
    const s = logged();
    expect(burnedKcalFrom(server.tables, USER, TODAY)).toBe(0); // not finished yet
    A.finishWorkout(ctx(), s.id, 60);
    expect(burnedKcalFrom(server.tables, USER, TODAY)).toBe(350);
    A.setWorkoutKcal(ctx(), s.id, 420);
    expect(burnedKcalFrom(server.tables, USER, TODAY)).toBe(420);
    expect(burnedKcalFrom(server.tables, 'someone-else', TODAY)).toBe(0);
    expect(burnedKcalFrom(server.tables, USER, '2026-10-21')).toBe(0);
  });
  it('editing sets keeps the saved calories; clearing goes back to the estimate', () => {
    const s = logged();
    A.setWorkoutKcal(ctx(), s.id, 300);
    A.saveWorkoutLog(ctx(), s.id, [{ ex: 'bench-press', sets: [{ reps: 8, kg: 40 }, { reps: 8, kg: 40 }] }]);
    const row = dev.engine.get('workout_sessions', s.id)!;
    expect(savedKcal(row.log)).toBe(300);
    expect(A.toSessionData(row).exercises[0]!.sets).toHaveLength(2);
    A.setWorkoutKcal(ctx(), s.id, null);
    expect(savedKcal(dev.engine.get('workout_sessions', s.id)!.log)).toBeNull();
  });
  it('finishing still ticks the workout habit and gives XP', () => {
    const s = logged();
    const res = A.finishWorkout(ctx(), s.id, 30);
    expect(res?.habit).toBe('Workout');
    expect(A.workoutHabitDone(ctx(), TODAY)).toBe(true);
    expect(A.totalXp(ctx())).toBeGreaterThan(0);
  });
});
