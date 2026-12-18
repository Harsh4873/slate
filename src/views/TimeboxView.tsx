import {
  AlertCircle,
  CalendarClock,
  Check,
  Clock,
  Play,
  Plus,
  Timer,
} from 'lucide-react';
import type { CSSProperties, MouseEvent } from 'react';
import { useMemo, useState } from 'react';
import type { Section, Task } from '../model';
import { taskPointValue } from '../momentum';
import {
  DEFAULT_TIMEBOX_DURATION_MIN,
  classifyTimebox,
  computeTimelineSnapshot,
  formatDuration,
  formatMinutesUntil,
  formatTimeMin,
  formatTimeMinExact,
  formatTimeRange,
  inferSuggestedMinutes,
} from '../timebox';
import type { usePomodoro } from '../usePomodoro';

type Pomodoro = ReturnType<typeof usePomodoro>;

function blockHeightPx(durationMin: number): number {
  if (durationMin <= 15) return 54;
  if (durationMin <= 30) return 62;
  if (durationMin <= 45) return 70;
  if (durationMin <= 60) return 78;
  if (durationMin <= 90) return 92;
  return Math.min(132, Math.round(92 + (durationMin - 90) * 0.45));
}

export function TimeboxView({
  tasks,
  sections,
  nowMin,
  pomodoro,
  compact = false,
  onToggleTask,
  onEditTask,
  onUpdateTask,
  onAddTimebox,
  onScheduleExisting,
}: {
  tasks: Task[];
  sections: Section[];
  nowMin: number;
  pomodoro: Pomodoro;
  compact?: boolean;
  onToggleTask: (task: Task, origin: { x: number; y: number }) => void;
  onEditTask: (task: Task) => void;
  onUpdateTask: (taskId: string, patch: Partial<Pick<Task, 'startMin' | 'durationMin'>>) => void;
  onAddTimebox: (suggestedStartMin: number) => void;
  onScheduleExisting: (task: Task, startMin: number) => void;
}) {
  const [showUnscheduled, setShowUnscheduled] = useState(false);
  const sectionById = useMemo(
    () => new Map(sections.map((section) => [section.id, section])),
    [sections],
  );
  const snapshot = useMemo(() => computeTimelineSnapshot(tasks, nowMin), [tasks, nowMin]);
  const scheduled = snapshot.scheduled;
  const doneCount = scheduled.filter((task) => task.done).length;
  const pct = scheduled.length > 0 ? Math.round((doneCount / scheduled.length) * 100) : 0;

  // Determine where the live playhead line lands relative to scheduled blocks.
  const playheadPlacement = useMemo(() => {
    if (!scheduled.length) return null;
    for (let index = 0; index < scheduled.length; index += 1) {
      const task = scheduled[index];
      const start = task.startMin ?? 0;
      const duration = task.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN;
      const end = start + duration;
      if (nowMin < start) {
        return { kind: 'before' as const, index };
      }
      if (nowMin >= start && nowMin < end) {
        const frac = Math.min(0.96, Math.max(0.04, (nowMin - start) / duration));
        return { kind: 'inside' as const, index, fraction: frac };
      }
    }
    return { kind: 'after' as const, index: scheduled.length - 1 };
  }, [scheduled, nowMin]);

  function handleCheckClick(event: MouseEvent<HTMLButtonElement>, task: Task) {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    onToggleTask(task, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }

  function nextFreeStartMin(): number {
    if (scheduled.length === 0) return Math.round(nowMin / 15) * 15 % 1440;
    const last = scheduled[scheduled.length - 1];
    const lastEnd = (last.startMin ?? 420) + (last.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN);
    return Math.min(23 * 60 + 30, lastEnd);
  }

  function slotTaskNow(task: Task) {
    const start = Math.round(nowMin / 5) * 5 % 1440;
    onScheduleExisting(task, start);
  }

  const nowLabel = formatTimeMinExact(nowMin);

  return (
    <section className={`timebox-panel${compact ? ' is-compact' : ''}`}>
      <header className="timebox-header">
        <div className="timebox-title-block">
          <div className="timebox-title-row">
            <CalendarClock aria-hidden="true" />
            <h3>Day timebox</h3>
            {scheduled.length > 0 && (
              <span className={`routine-ratio${pct === 100 ? ' is-complete' : ''}`}>
                {doneCount}/{scheduled.length}
              </span>
            )}
          </div>
          {scheduled.length > 0 && (
            <div className="routine-progress-track" aria-hidden="true">
              <div className="routine-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <div className="timebox-header-actions">
          {snapshot.slipped.length > 0 && (
            <span className="slipped-badge" title={`${snapshot.slipped.length} unchecked block(s) past end time`}>
              <AlertCircle aria-hidden="true" />
              {snapshot.slipped.length} missed
            </span>
          )}
          <button
            type="button"
            className="chip-button is-accent"
            onClick={() => onAddTimebox(nextFreeStartMin())}
          >
            <Plus aria-hidden="true" /> Block
          </button>
        </div>
      </header>

      {scheduled.length === 0 ? (
        <div className="timebox-empty">
          <Clock aria-hidden="true" />
          <p>No timeboxes scheduled yet.</p>
          <span>Add a time range to any task (or import a schedule) to build your live timeline with a playhead.</span>
          <button
            type="button"
            className="button button-primary"
            onClick={() => onAddTimebox(Math.round(nowMin / 15) * 15 % 1440)}
          >
            <Plus aria-hidden="true" /> Add first timebox
          </button>
        </div>
      ) : (
        <div className="timeline-stack" role="list" aria-label="Daily timebox schedule">
          {scheduled.map((task, index) => {
            const startMin = task.startMin ?? 0;
            const durationMin = task.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN;
            const endMin = startMin + durationMin;
            const status = classifyTimebox(task, nowMin);
            const section = sectionById.get(task.sectionId);
            const blockColor = task.color ?? section?.color ?? '#3a6ea5';
            const running = pomodoro.isRunning(task.id);
            const suggested = inferSuggestedMinutes(task);
            const xp = taskPointValue(task);
            const isPlayheadBefore = playheadPlacement?.kind === 'before' && playheadPlacement.index === index;
            const isPlayheadInside = playheadPlacement?.kind === 'inside' && playheadPlacement.index === index;
            const elapsedPct = isPlayheadInside ? Math.round(playheadPlacement.fraction * 100) : 0;
            const prevEnd = index > 0
              ? (scheduled[index - 1].startMin ?? 0) + (scheduled[index - 1].durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN)
              : startMin;
            const gapMin = startMin - prevEnd;
            const remainingMin = endMin - nowMin;

            return (
              <div key={task.id} className="timeline-entry">
                {gapMin >= 15 && (
                  <button
                    type="button"
                    className="timeline-gap"
                    onClick={() => onAddTimebox(prevEnd)}
                  >
                    <span>{formatDuration(gapMin)} open · {formatTimeRange(prevEnd, gapMin)}</span>
                    <Plus aria-hidden="true" />
                  </button>
                )}

                {isPlayheadBefore && (
                  <div className="timeline-playhead" aria-label={`Current time ${nowLabel}`}>
                    <span className="playhead-dot" />
                    <span className="playhead-time">{nowLabel}</span>
                    <span className="playhead-line" />
                  </div>
                )}

                <div
                  role="listitem"
                  className={`timebox-block is-${status}${running ? ' is-running' : ''}`}
                  style={{
                    '--block-color': blockColor,
                    '--block-elapsed': `${elapsedPct}%`,
                    minHeight: `${blockHeightPx(durationMin)}px`,
                  } as CSSProperties}
                  onClick={() => onEditTask(task)}
                >
                  {status === 'now' && (
                    <span
                      className="timebox-progress-wash"
                      style={{ width: `${elapsedPct}%` }}
                      aria-hidden="true"
                    />
                  )}
                  {isPlayheadInside && (
                    <span
                      className="timebox-inline-playhead"
                      style={{ top: `${Math.max(8, Math.min(92, elapsedPct))}%` }}
                      aria-hidden="true"
                    >
                      <span className="playhead-dot" />
                      <span className="playhead-mini-time">{nowLabel}</span>
                    </span>
                  )}

                  <div className="timebox-rail">
                    <span className="timebox-start">{formatTimeMin(startMin)}</span>
                    <span className="timebox-dur">{formatDuration(durationMin)}</span>
                  </div>

                  <button
                    type="button"
                    className="task-check timebox-check"
                    role="checkbox"
                    aria-checked={task.done}
                    aria-label={task.done ? `Uncheck ${task.title}` : `Complete ${task.title}`}
                    onClick={(event) => handleCheckClick(event, task)}
                  >
                    <span className="task-bubble" />
                    <Check aria-hidden="true" />
                  </button>

                  <div className="timebox-content">
                    <div className="timebox-title-line">
                      <span className="timebox-title">{task.title}</span>
                      {status === 'now' && <span className="live-pill">NOW · {formatMinutesUntil(remainingMin)} left</span>}
                      {status === 'slipped' && <span className="slipped-pill">Missed</span>}
                    </div>
                    <div className="timebox-meta">
                      <span>{formatTimeRange(startMin, durationMin)}</span>
                      {task.notes && <span className="timebox-note-preview">{task.notes}</span>}
                      <span className="xp-chip">+{xp}</span>
                    </div>
                  </div>

                  <div className="timebox-actions" onClick={(event) => event.stopPropagation()}>
                    {status === 'slipped' && (
                      <button
                        type="button"
                        className="chip-button"
                        title="Push this block to right now"
                        onClick={() => onUpdateTask(task.id, { startMin: Math.round(nowMin / 5) * 5 % 1440 })}
                      >
                        Now
                      </button>
                    )}
                    <button
                      type="button"
                      className={`mini-timer-btn${running ? ' is-running' : ''}`}
                      aria-label={running ? 'Pause focus timer' : `Start ${suggested} minute focus timer`}
                      onClick={() => pomodoro.toggle(task.id, suggested)}
                    >
                      {running ? <Timer aria-hidden="true" /> : <Play aria-hidden="true" />}
                      <span>{suggested}m</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {playheadPlacement?.kind === 'after' && (
            <div className="timeline-playhead is-trailing" aria-label={`Current time ${nowLabel}`}>
              <span className="playhead-dot" />
              <span className="playhead-time">{nowLabel}</span>
              <span className="playhead-line" />
            </div>
          )}
        </div>
      )}

      {snapshot.unscheduled.length > 0 && (
        <div className="unscheduled-tray">
          <button
            type="button"
            className="unscheduled-toggle"
            aria-expanded={showUnscheduled}
            onClick={() => setShowUnscheduled((open) => !open)}
          >
            <span>Unscheduled tasks ({snapshot.unscheduled.length})</span>
            <span>{showUnscheduled ? 'Hide' : 'Slot into day'}</span>
          </button>
          {showUnscheduled && (
            <ul className="unscheduled-list">
              {snapshot.unscheduled.slice(0, compact ? 6 : 20).map((task) => (
                <li key={task.id} className="unscheduled-row">
                  <span className="unscheduled-title">{task.title || 'Untitled task'}</span>
                  <button
                    type="button"
                    className="chip-button is-accent"
                    onClick={() => slotTaskNow(task)}
                  >
                    + Now
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
