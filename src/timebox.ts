import type { Daypart, Task } from './model';

export const DEFAULT_TIMEBOX_DURATION_MIN = 30;
export const MIN_TIMEBOX_DURATION_MIN = 5;
export const MAX_TIMEBOX_DURATION_MIN = 720;

export type TimeboxStatus = 'done' | 'now' | 'slipped' | 'upcoming';

export function isValidStartMin(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1440;
}

export function isValidDurationMin(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= MIN_TIMEBOX_DURATION_MIN
    && value <= MAX_TIMEBOX_DURATION_MIN;
}

export function nowMinutesOfDay(date: Date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
}

export function currentDaypart(nowMin: number = nowMinutesOfDay()): Daypart {
  if (nowMin < 12 * 60) return 'morning';
  if (nowMin < 17 * 60) return 'afternoon';
  return 'evening';
}

export function formatTimeMin(min: number): string {
  const clamped = ((Math.round(min) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(clamped / 60);
  const minute = clamped % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return minute === 0 ? `${hour12} ${suffix}` : `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatTimeMinExact(min: number): string {
  const clamped = ((Math.round(min) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(clamped / 60);
  const minute = clamped % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatTimeInput(min: number): string {
  const clamped = ((Math.round(min) % 1440) + 1440) % 1440;
  const hour = String(Math.floor(clamped / 60)).padStart(2, '0');
  const minute = String(clamped % 60).padStart(2, '0');
  return `${hour}:${minute}`;
}

export function parseTimeInput(value: string): number | undefined {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return hour * 60 + minute;
}

export function formatDuration(min: number): string {
  const rounded = Math.max(0, Math.round(min));
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function formatTimeRange(startMin: number, durationMin: number): string {
  return `${formatTimeMin(startMin)} – ${formatTimeMin(startMin + durationMin)}`;
}

/** Parses 12h or 24h clock strings like "7am", "7:10pm", "13:30", "12:00". */
export function parseTimeToken(raw: string): number | undefined {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/);
  if (!match) return undefined;
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (minute < 0 || minute > 59) return undefined;
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    if (meridiem === 'am') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour < 0 || hour > 23) {
    return undefined;
  }
  return hour * 60 + minute;
}

/**
 * Extracts a leading clock time or range from a task title when present, e.g.
 * "09:00-11:30 Deep work", "7:10am–7:30am Breakfast", or "1:00pm Walk".
 */
export function extractInlineTime(rawTitle: string): {
  title: string;
  startMin?: number;
  durationMin?: number;
} {
  const trimmed = rawTitle.trim();
  const rangeMatch = trimmed.match(
    /^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+(.+)$/i,
  );
  if (rangeMatch) {
    const startRaw = rangeMatch[1];
    const endRaw = rangeMatch[2];
    const hasStartMeridiem = /(am|pm)$/i.test(startRaw.trim());
    const endMeridiem = endRaw.trim().match(/(am|pm)$/i)?.[1];
    const startMin = parseTimeToken(!hasStartMeridiem && endMeridiem ? `${startRaw}${endMeridiem}` : startRaw);
    const endMin = parseTimeToken(endRaw);
    if (startMin !== undefined && endMin !== undefined) {
      let diff = endMin - startMin;
      if (diff <= 0) diff += 1440;
      if (isValidDurationMin(diff)) {
        return { title: rangeMatch[3].trim(), startMin, durationMin: diff };
      }
    }
  }

  const singleMatch = trimmed.match(/^(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+(?:\((\d+)\s*(?:m|min|mins|hr|h)\)\s+)?(.+)$/i);
  if (singleMatch) {
    const startMin = parseTimeToken(singleMatch[1]);
    if (startMin !== undefined) {
      const durValue = singleMatch[2] ? Number(singleMatch[2]) : undefined;
      const isHours = singleMatch[2] ? /\(\d+\s*(?:hr|h)\)/i.test(singleMatch[0]) : false;
      const durationMin = durValue !== undefined
        ? Math.min(MAX_TIMEBOX_DURATION_MIN, Math.max(MIN_TIMEBOX_DURATION_MIN, isHours ? durValue * 60 : durValue))
        : undefined;
      return {
        title: singleMatch[3].trim(),
        startMin,
        ...(durationMin !== undefined ? { durationMin } : {}),
      };
    }
  }

  return { title: trimmed };
}

/**
 * Infers a helpful one-tap focus timer duration (in minutes) from a task's
 * scheduled duration or title text (e.g. "45-minute", "10–20 minutes", "5 min").
 */
export function inferSuggestedMinutes(task: Pick<Task, 'title' | 'durationMin'>): number {
  const title = task.title.toLowerCase();
  // Explicit minute range in title (e.g. "10–20 minutes", "15-20 min") -> midpoint.
  const rangeMatch = title.match(/\b(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})\s*(?:-\s*)?(?:min(?:ute)?s?)\b/);
  if (rangeMatch) {
    const lo = Number(rangeMatch[1]);
    const hi = Number(rangeMatch[2]);
    if (lo > 0 && hi >= lo && hi <= 180) {
      return Math.round((lo + hi) / 2);
    }
  }
  const singleMatch = title.match(/\b(\d{1,3})\s*(?:-\s*)?(?:min(?:ute)?s?)\b/);
  if (singleMatch) {
    const value = Number(singleMatch[1]);
    if (value >= 1 && value <= 180) {
      return value;
    }
  }
  if (task.durationMin !== undefined && isValidDurationMin(task.durationMin)) {
    return Math.min(90, task.durationMin);
  }
  return 25;
}

export function classifyTimebox(task: Task, nowMin: number): TimeboxStatus {
  if (task.done) return 'done';
  if (task.startMin === undefined) return 'upcoming';
  const duration = task.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN;
  const endMin = task.startMin + duration;
  if (nowMin >= task.startMin && nowMin < endMin) return 'now';
  if (nowMin >= endMin) return 'slipped';
  return 'upcoming';
}

export interface TimelineSnapshot {
  scheduled: Task[];
  unscheduled: Task[];
  active: Task | null;
  next: Task | null;
  slipped: Task[];
  startHour: number;
  endHour: number;
}

export function sortScheduledTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((left, right) => {
    const lStart = left.startMin ?? 0;
    const rStart = right.startMin ?? 0;
    if (lStart !== rStart) return lStart - rStart;
    return left.order - right.order || left.id.localeCompare(right.id);
  });
}

export function computeTimelineSnapshot(tasks: Task[], nowMin: number): TimelineSnapshot {
  const live = tasks.filter((task) => !task.deleted);
  const scheduled = sortScheduledTasks(live.filter((task) => isValidStartMin(task.startMin)));
  const unscheduled = live.filter((task) => !isValidStartMin(task.startMin) && !task.done);

  let active: Task | null = null;
  let next: Task | null = null;
  const slipped: Task[] = [];

  for (const task of scheduled) {
    const status = classifyTimebox(task, nowMin);
    if (status === 'now' && !active) {
      active = task;
    } else if (status === 'slipped') {
      slipped.push(task);
    } else if (status === 'upcoming' && !task.done && (task.startMin ?? 0) >= nowMin && !next) {
      next = task;
    }
  }

  let startHour = 7;
  let endHour = 23;
  if (scheduled.length > 0) {
    const minStart = Math.min(...scheduled.map((task) => task.startMin ?? 420));
    const maxEnd = Math.max(
      ...scheduled.map((task) => (task.startMin ?? 420) + (task.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN)),
    );
    startHour = Math.max(0, Math.floor(minStart / 60));
    endHour = Math.min(24, Math.max(startHour + 2, Math.ceil(maxEnd / 60)));
  }

  return { scheduled, unscheduled, active, next, slipped, startHour, endHour };
}

export function formatMinutesUntil(minutes: number): string {
  const rounded = Math.max(0, Math.ceil(minutes));
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.floor(rounded / 60);
  const rem = rounded % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function dayCountdownLabel(nowMin: number, targetEndMin = 23 * 60): string {
  const remaining = targetEndMin - nowMin;
  if (remaining > 0) return `${formatMinutesUntil(remaining)} left today`;
  const midnightRem = 1440 - nowMin;
  return `${formatMinutesUntil(midnightRem)} until midnight`;
}
