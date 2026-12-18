import { describe, expect, it } from 'vitest';
import type { Task } from './model';
import {
  applyCompletionReward,
  auditDayRollover,
  comboMultiplier,
  computeStreakSummary,
  computeTodayStats,
  createDefaultMomentum,
  levelFromXp,
  parseMomentum,
  syncTodayHistory,
  taskPointValue,
} from './momentum';

function makeTask(overrides: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    sectionId: 'sec-1',
    notes: '',
    done: false,
    order: 1000,
    createdAt: '2026-07-12T10:00:00.000Z',
    updatedAt: '2026-07-12T10:00:00.000Z',
    ...overrides,
  };
}

describe('XP, levels & combos', () => {
  it('assigns XP by explicit points, duration, or priority', () => {
    expect(taskPointValue(makeTask({ id: '1', title: 'Default' }))).toBe(10);
    expect(taskPointValue(makeTask({ id: '2', title: 'Custom', points: 40 }))).toBe(40);
    expect(taskPointValue(makeTask({ id: '3', title: 'Deep', durationMin: 120 }))).toBe(30);
    expect(taskPointValue(makeTask({ id: '4', title: 'Session', durationMin: 45 }))).toBe(20);
    expect(taskPointValue(makeTask({ id: '5', title: 'High', priority: 'high' }))).toBe(20);
  });

  it('scales combo multipliers and computes levels smoothly', () => {
    expect(comboMultiplier(1)).toBe(1);
    expect(comboMultiplier(2)).toBe(1.5);
    expect(comboMultiplier(4)).toBe(2);
    expect(comboMultiplier(6)).toBe(2.5);

    expect(levelFromXp(0)).toEqual({ level: 1, currentXp: 0, nextLevelXp: 100, progressPct: 0 });
    expect(levelFromXp(100)).toEqual({ level: 2, currentXp: 0, nextLevelXp: 150, progressPct: 0 });
    expect(levelFromXp(175)).toEqual({ level: 2, currentXp: 75, nextLevelXp: 150, progressPct: 50 });
  });

  it('awards combo, section-clear, and perfect-day bonuses and restores a shield', () => {
    const start = { ...createDefaultMomentum(), shields: 1 };
    const t = makeTask({ id: 't1', title: 'Task' });
    const first = applyCompletionReward(start, t, 1_000_000);
    expect(first.comboCount).toBe(1);
    expect(first.earnedXp).toBe(10);

    const second = applyCompletionReward(first.nextMomentum, t, 1_010_000);
    expect(second.comboCount).toBe(2);
    expect(second.tier).toBe('combo');
    expect(second.earnedXp).toBe(15);

    const perfect = applyCompletionReward(second.nextMomentum, t, 1_020_000, { allCleared: true });
    expect(perfect.tier).toBe('perfect');
    expect(perfect.nextMomentum.shields).toBe(2);
  });
});

describe('stats, streaks & shield rollover', () => {
  it('computes today stats including pomodoro XP and slipped blocks', () => {
    const tasks = [
      makeTask({ id: 'a', title: 'Done', done: true, pomodoroCompleted: 2 }),
      makeTask({ id: 'b', title: 'Missed', startMin: 480, durationMin: 30 }),
      makeTask({ id: 'c', title: 'Deleted', deleted: true }),
    ];
    const stats = computeTodayStats(tasks, 600);
    expect(stats.total).toBe(2);
    expect(stats.done).toBe(1);
    expect(stats.pct).toBe(50);
    expect(stats.slippedCount).toBe(1);
    expect(stats.pomodoroCount).toBe(2);
    expect(stats.earnedXp).toBe(60); // 10 task + 50 pomodoros
  });

  it('tracks consecutive streak days, at-risk flag, and chips a shield after a missed day', () => {
    let m = createDefaultMomentum();
    m = syncTodayHistory(m, '2026-07-10', {
      total: 10, done: 9, pct: 90, earnedXp: 90, scheduledTotal: 0, scheduledDone: 0, slippedCount: 0, pomodoroCount: 0,
    });
    m = syncTodayHistory(m, '2026-07-11', {
      total: 10, done: 10, pct: 100, earnedXp: 120, scheduledTotal: 0, scheduledDone: 0, slippedCount: 0, pomodoroCount: 0,
    });
    const streak = computeStreakSummary(m, '2026-07-12', 40, true, 19 * 60);
    expect(streak.current).toBe(2);
    expect(streak.atRisk).toBe(true);
    expect(streak.weekDots).toHaveLength(7);

    const missed = {
      ...m,
      lastAuditDate: '2026-07-12',
    };
    const rolled = auditDayRollover(missed, '2026-07-13');
    expect(rolled.shields).toBe(2); // missed 2026-07-12
  });

  it('sanitizes malformed momentum payloads safely', () => {
    const parsed = parseMomentum({ shields: 99, dailyTargetPct: 5, history: { bad: {}, '2026-07-12': { done: 9, total: 5, goalMet: true } } });
    expect(parsed.shields).toBe(3);
    expect(parsed.dailyTargetPct).toBe(40);
    expect(parsed.history.bad).toBeUndefined();
    expect(parsed.history['2026-07-12'].done).toBe(5);
  });
});
