import { describe, expect, it } from 'vitest';
import type { Task } from './model';
import {
  classifyTimebox,
  computeTimelineSnapshot,
  currentDaypart,
  extractInlineTime,
  formatDuration,
  formatTimeMin,
  formatTimeRange,
  inferSuggestedMinutes,
  parseTimeInput,
  parseTimeToken,
} from './timebox';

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

describe('time formatting & parsing', () => {
  it('formats minutes as 12-hour clock labels and durations', () => {
    expect(formatTimeMin(420)).toBe('7 AM');
    expect(formatTimeMin(430)).toBe('7:10 AM');
    expect(formatTimeMin(720)).toBe('12 PM');
    expect(formatTimeMin(0)).toBe('12 AM');
    expect(formatTimeMin(810)).toBe('1:30 PM');
    expect(formatDuration(10)).toBe('10m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(150)).toBe('2h 30m');
    expect(formatTimeRange(540, 150)).toBe('9 AM – 11:30 AM');
  });

  it('parses 12h/24h time tokens and HTML time inputs', () => {
    expect(parseTimeToken('7am')).toBe(420);
    expect(parseTimeToken('7:10am')).toBe(430);
    expect(parseTimeToken('12:30pm')).toBe(750);
    expect(parseTimeToken('12:00am')).toBe(0);
    expect(parseTimeToken('13:45')).toBe(825);
    expect(parseTimeToken('25:00')).toBeUndefined();
    expect(parseTimeInput('09:15')).toBe(555);
    expect(parseTimeInput('bad')).toBeUndefined();
  });

  it('extracts leading time ranges and single times from imported titles', () => {
    expect(extractInlineTime('9:00-11:30am Deep work')).toEqual({
      title: 'Deep work',
      startMin: 540,
      durationMin: 150,
    });
    expect(extractInlineTime('7:00am-7:10am Morning prep')).toEqual({
      title: 'Morning prep',
      startMin: 420,
      durationMin: 10,
    });
    expect(extractInlineTime('1:00pm (10m) Walk outside')).toEqual({
      title: 'Walk outside',
      startMin: 780,
      durationMin: 10,
    });
    expect(extractInlineTime('Just a regular task')).toEqual({
      title: 'Just a regular task',
    });
  });
});

describe('suggestions, dayparts & classification', () => {
  it('infers sensible focus timer durations from task text or durationMin', () => {
    expect(inferSuggestedMinutes({ title: 'Meditate for 5 minutes' })).toBe(5);
    expect(inferSuggestedMinutes({ title: 'Complete one 45-minute distraction-free work session' })).toBe(45);
    expect(inferSuggestedMinutes({ title: 'Do 10–20 minutes of guided relaxation' })).toBe(15);
    expect(inferSuggestedMinutes({ title: 'Focus block', durationMin: 60 })).toBe(60);
    expect(inferSuggestedMinutes({ title: 'Long reading', durationMin: 150 })).toBe(90);
    expect(inferSuggestedMinutes({ title: 'Plain task' })).toBe(25);
  });

  it('classifies dayparts and timebox states accurately', () => {
    expect(currentDaypart(480)).toBe('morning');
    expect(currentDaypart(720)).toBe('afternoon');
    expect(currentDaypart(1020)).toBe('evening');

    const block = makeTask({ id: 't1', title: 'Work', startMin: 540, durationMin: 60 });
    expect(classifyTimebox(block, 539)).toBe('upcoming');
    expect(classifyTimebox(block, 540)).toBe('now');
    expect(classifyTimebox(block, 599)).toBe('now');
    expect(classifyTimebox(block, 600)).toBe('slipped');
    expect(classifyTimebox({ ...block, done: true }, 610)).toBe('done');
  });

  it('computes active, next, slipped, and unscheduled summary', () => {
    const tasks = [
      makeTask({ id: 'a', title: 'Early', startMin: 480, durationMin: 30 }),
      makeTask({ id: 'b', title: 'Current', startMin: 540, durationMin: 60 }),
      makeTask({ id: 'c', title: 'Later', startMin: 660, durationMin: 30 }),
      makeTask({ id: 'd', title: 'Floating' }),
    ];
    const snap = computeTimelineSnapshot(tasks, 560);
    expect(snap.slipped.map((task) => task.id)).toEqual(['a']);
    expect(snap.active?.id).toBe('b');
    expect(snap.next?.id).toBe('c');
    expect(snap.unscheduled.map((task) => task.id)).toEqual(['d']);
  });
});
