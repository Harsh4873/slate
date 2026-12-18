import { addDays, fromDateKey, toDateKey } from './dates';
import type { Task } from './model';
import { isValidDurationMin, isValidStartMin, classifyTimebox } from './timebox';

export const MOMENTUM_STORAGE_KEY = 'slate-momentum-v1';
export const COMBO_WINDOW_MS = 15 * 60_000;
export const DEFAULT_MAX_SHIELDS = 3;
export const DEFAULT_DAILY_TARGET_PCT = 80;

export interface DailyHistoryEntry {
  done: number;
  total: number;
  xp: number;
  pct: number;
  goalMet: boolean;
  perfect: boolean;
}

export interface MomentumState {
  version: 1;
  soundEnabled: boolean;
  dailyTargetPct: number;
  shields: number;
  maxShields: number;
  stakeReward: string;
  stakePenalty: string;
  comboCount: number;
  comboLastAt: number;
  bonusXp: number;
  history: Record<string, DailyHistoryEntry>;
  lastAuditDate: string | null;
}

export function createDefaultMomentum(): MomentumState {
  return {
    version: 1,
    soundEnabled: true,
    dailyTargetPct: DEFAULT_DAILY_TARGET_PCT,
    shields: DEFAULT_MAX_SHIELDS,
    maxShields: DEFAULT_MAX_SHIELDS,
    stakeReward: '',
    stakePenalty: '',
    comboCount: 0,
    comboLastAt: 0,
    bonusXp: 0,
    history: {},
    lastAuditDate: null,
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function parseMomentum(raw: unknown): MomentumState {
  if (!raw || typeof raw !== 'object') return createDefaultMomentum();
  const data = raw as Record<string, unknown>;
  const defaults = createDefaultMomentum();
  const maxShields = clampInt(data.maxShields, 1, 5, defaults.maxShields);
  const history: Record<string, DailyHistoryEntry> = {};
  if (data.history && typeof data.history === 'object') {
    for (const [key, value] of Object.entries(data.history as Record<string, unknown>)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object') continue;
      const entry = value as Record<string, unknown>;
      const total = clampInt(entry.total, 0, 5000, 0);
      const done = clampInt(entry.done, 0, total, 0);
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      history[key] = {
        done,
        total,
        xp: clampInt(entry.xp, 0, 1_000_000, 0),
        pct,
        goalMet: entry.goalMet === true,
        perfect: entry.perfect === true,
      };
    }
  }
  return {
    version: 1,
    soundEnabled: data.soundEnabled !== false,
    dailyTargetPct: clampInt(data.dailyTargetPct, 40, 100, defaults.dailyTargetPct),
    shields: clampInt(data.shields, 0, maxShields, maxShields),
    maxShields,
    stakeReward: typeof data.stakeReward === 'string' ? data.stakeReward.slice(0, 120) : '',
    stakePenalty: typeof data.stakePenalty === 'string' ? data.stakePenalty.slice(0, 120) : '',
    comboCount: clampInt(data.comboCount, 0, 999, 0),
    comboLastAt: typeof data.comboLastAt === 'number' && Number.isFinite(data.comboLastAt) && data.comboLastAt >= 0
      ? data.comboLastAt
      : 0,
    bonusXp: clampInt(data.bonusXp, 0, 10_000_000, 0),
    history,
    lastAuditDate: typeof data.lastAuditDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.lastAuditDate)
      ? data.lastAuditDate
      : null,
  };
}

export function loadMomentum(): MomentumState {
  try {
    const raw = window.localStorage.getItem(MOMENTUM_STORAGE_KEY);
    if (!raw) return createDefaultMomentum();
    return parseMomentum(JSON.parse(raw) as unknown);
  } catch {
    return createDefaultMomentum();
  }
}

export function saveMomentum(momentum: MomentumState): void {
  try {
    window.localStorage.setItem(MOMENTUM_STORAGE_KEY, JSON.stringify(momentum));
  } catch {
    // Storage may be blocked; keep momentum in memory for this session.
  }
}

export function clearMomentumStorage(): void {
  try {
    window.localStorage.removeItem(MOMENTUM_STORAGE_KEY);
  } catch {
    // Ignore storage block errors on sign-out cleanup.
  }
}

export function taskPointValue(task: Task): number {
  if (typeof task.points === 'number' && Number.isInteger(task.points) && task.points >= 1 && task.points <= 500) {
    return task.points;
  }
  if (isValidDurationMin(task.durationMin)) {
    if (task.durationMin >= 90) return 30;
    if (task.durationMin >= 45) return 20;
    if (task.durationMin >= 20) return 15;
  }
  if (task.priority === 'high') return 20;
  if (task.priority === 'medium') return 15;
  return 10;
}

export function comboMultiplier(comboCount: number): number {
  if (comboCount >= 6) return 2.5;
  if (comboCount >= 4) return 2;
  if (comboCount >= 2) return 1.5;
  return 1;
}

export function activeComboCount(momentum: MomentumState, now: number): number {
  if (momentum.comboCount <= 0 || momentum.comboLastAt <= 0) return 0;
  return now - momentum.comboLastAt <= COMBO_WINDOW_MS ? momentum.comboCount : 0;
}

export interface LevelInfo {
  level: number;
  currentXp: number;
  nextLevelXp: number;
  progressPct: number;
}

export function levelFromXp(totalXp: number): LevelInfo {
  let remaining = Math.max(0, Math.round(totalXp));
  let level = 1;
  let need = 100;
  while (remaining >= need) {
    remaining -= need;
    level += 1;
    need = 100 + (level - 1) * 50;
  }
  return {
    level,
    currentXp: remaining,
    nextLevelXp: need,
    progressPct: Math.min(100, Math.round((remaining / need) * 100)),
  };
}

export interface TodayStats {
  total: number;
  done: number;
  pct: number;
  earnedXp: number;
  scheduledTotal: number;
  scheduledDone: number;
  slippedCount: number;
  pomodoroCount: number;
}

export function computeTodayStats(tasks: Task[], nowMin: number): TodayStats {
  const live = tasks.filter((task) => !task.deleted);
  let done = 0;
  let earnedXp = 0;
  let scheduledTotal = 0;
  let scheduledDone = 0;
  let slippedCount = 0;
  let pomodoroCount = 0;

  for (const task of live) {
    const pomos = task.pomodoroCompleted ?? 0;
    pomodoroCount += pomos;
    earnedXp += pomos * 25;
    if (task.done) {
      done += 1;
      earnedXp += taskPointValue(task);
    }
    if (isValidStartMin(task.startMin)) {
      scheduledTotal += 1;
      if (task.done) scheduledDone += 1;
      else if (classifyTimebox(task, nowMin) === 'slipped') slippedCount += 1;
    }
  }

  const total = live.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return {
    total,
    done,
    pct,
    earnedXp,
    scheduledTotal,
    scheduledDone,
    slippedCount,
    pomodoroCount,
  };
}

export function totalLifetimeXp(momentum: MomentumState, todayKey: string, todayEarnedXp: number): number {
  let pastXp = 0;
  for (const [key, entry] of Object.entries(momentum.history)) {
    if (key !== todayKey) pastXp += entry.xp;
  }
  return pastXp + todayEarnedXp + momentum.bonusXp;
}

export interface WeekDot {
  dateKey: string;
  label: string;
  status: 'perfect' | 'met' | 'partial' | 'missed' | 'today';
}

export interface StreakSummary {
  current: number;
  best: number;
  goalMetToday: boolean;
  atRisk: boolean;
  weekDots: WeekDot[];
}

const WEEKDAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function computeStreakSummary(
  momentum: MomentumState,
  todayKey: string,
  todayPct: number,
  hasTasks: boolean,
  nowMin: number,
): StreakSummary {
  const goalMetToday = hasTasks && todayPct >= momentum.dailyTargetPct;
  const isGoalMetOn = (key: string) => {
    if (key === todayKey) return goalMetToday || momentum.history[key]?.goalMet === true;
    return momentum.history[key]?.goalMet === true;
  };

  let current = 0;
  const todayDate = fromDateKey(todayKey);
  if (isGoalMetOn(todayKey)) {
    current = 1;
    for (let offset = 1; offset <= 365; offset += 1) {
      if (isGoalMetOn(toDateKey(addDays(todayDate, -offset)))) current += 1;
      else break;
    }
  } else {
    for (let offset = 1; offset <= 365; offset += 1) {
      if (isGoalMetOn(toDateKey(addDays(todayDate, -offset)))) current += 1;
      else break;
    }
  }

  // Calculate best historical streak across recorded keys.
  const metKeys = new Set(
    Object.entries(momentum.history)
      .filter(([, entry]) => entry.goalMet)
      .map(([key]) => key),
  );
  if (goalMetToday) metKeys.add(todayKey);
  const sortedKeys = [...metKeys].sort();
  let best = current;
  let run = 0;
  let prevKey: string | null = null;
  for (const key of sortedKeys) {
    if (prevKey && toDateKey(addDays(fromDateKey(prevKey), 1)) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > best) best = run;
    prevKey = key;
  }

  const weekDots: WeekDot[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = addDays(todayDate, -offset);
    const key = toDateKey(date);
    const entry = momentum.history[key];
    let status: WeekDot['status'];
    if (offset === 0) {
      if (hasTasks && (todayPct === 100 || entry?.perfect)) status = 'perfect';
      else if (goalMetToday || entry?.goalMet) status = 'met';
      else status = 'today';
    } else if (entry?.perfect) {
      status = 'perfect';
    } else if (entry?.goalMet) {
      status = 'met';
    } else if (entry && entry.done > 0) {
      status = 'partial';
    } else {
      status = 'missed';
    }
    weekDots.push({ dateKey: key, label: WEEKDAY_SHORT[date.getDay()], status });
  }

  const atRisk = hasTasks && !goalMetToday && nowMin >= 18 * 60;
  return { current, best, goalMetToday, atRisk, weekDots };
}

export interface CompletionReward {
  nextMomentum: MomentumState;
  earnedXp: number;
  comboCount: number;
  multiplier: number;
  label: string;
  tier: 'normal' | 'combo' | 'section' | 'perfect';
}

export function applyCompletionReward(
  momentum: MomentumState,
  task: Task,
  now: number,
  options: {
    sectionCleared?: boolean;
    sectionLabel?: string;
    daypartCleared?: boolean;
    daypartLabel?: string;
    allCleared?: boolean;
    recovered?: boolean;
  } = {},
): CompletionReward {
  const previousCombo = activeComboCount(momentum, now);
  const comboCount = previousCombo + 1;
  const multiplier = comboMultiplier(comboCount);
  const base = taskPointValue(task);
  let bonus = Math.round(base * (multiplier - 1));
  let label = comboCount >= 2 ? `${comboCount}× +${base + bonus} XP` : `+${base} XP`;
  let tier: CompletionReward['tier'] = comboCount >= 2 ? 'combo' : 'normal';

  if (options.recovered) {
    bonus += 5;
    label = `Recovered +${base + bonus} XP`;
  }
  if (options.daypartCleared) {
    bonus += 30;
    tier = 'section';
    label = `${options.daypartLabel ?? 'Part'} clear! +${base + bonus} XP`;
  }
  if (options.sectionCleared) {
    bonus += 50;
    tier = 'section';
    label = `${options.sectionLabel ?? 'List'} clear! +${base + bonus} XP`;
  }
  if (options.allCleared) {
    bonus += 100;
    tier = 'perfect';
    label = `Perfect day! +${base + bonus} XP`;
  }

  // Restore one shield when achieving a perfect day.
  const nextShields = options.allCleared
    ? Math.min(momentum.maxShields, momentum.shields + 1)
    : momentum.shields;

  const nextMomentum: MomentumState = {
    ...momentum,
    comboCount,
    comboLastAt: now,
    bonusXp: momentum.bonusXp + bonus,
    shields: nextShields,
  };

  return {
    nextMomentum,
    earnedXp: base + bonus,
    comboCount,
    multiplier,
    label,
    tier,
  };
}

export function syncTodayHistory(
  momentum: MomentumState,
  todayKey: string,
  stats: TodayStats,
): MomentumState {
  if (stats.total === 0) return momentum;
  const existing = momentum.history[todayKey];
  const goalMet = stats.pct >= momentum.dailyTargetPct || existing?.goalMet === true;
  const perfect = stats.pct === 100 || existing?.perfect === true;
  const nextEntry: DailyHistoryEntry = {
    done: Math.max(stats.done, existing?.done ?? 0),
    total: Math.max(stats.total, existing?.total ?? 0),
    xp: Math.max(stats.earnedXp, existing?.xp ?? 0),
    pct: Math.max(stats.pct, existing?.pct ?? 0),
    goalMet,
    perfect,
  };
  if (
    existing
    && existing.done === nextEntry.done
    && existing.total === nextEntry.total
    && existing.xp === nextEntry.xp
    && existing.pct === nextEntry.pct
    && existing.goalMet === nextEntry.goalMet
    && existing.perfect === nextEntry.perfect
  ) {
    return momentum;
  }
  return {
    ...momentum,
    history: { ...momentum.history, [todayKey]: nextEntry },
  };
}

/**
 * Audit yesterday once per new calendar day: if the user had recorded activity
 * before today and yesterday missed the goal, chip one shield (soft stakes).
 */
export function auditDayRollover(momentum: MomentumState, todayKey: string): MomentumState {
  if (momentum.lastAuditDate === todayKey) return momentum;
  const hadPriorActivity = Object.keys(momentum.history).some((key) => key < todayKey);
  if (!hadPriorActivity) {
    return { ...momentum, lastAuditDate: todayKey };
  }
  const yesterdayKey = toDateKey(addDays(fromDateKey(todayKey), -1));
  const yesterday = momentum.history[yesterdayKey];
  const missedYesterday = momentum.lastAuditDate !== null && (!yesterday || !yesterday.goalMet);
  return {
    ...momentum,
    lastAuditDate: todayKey,
    shields: missedYesterday ? Math.max(0, momentum.shields - 1) : momentum.shields,
  };
}
