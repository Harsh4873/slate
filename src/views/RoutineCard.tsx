import {
  Check,
  Edit3,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
  Timer,
} from 'lucide-react';
import { useState, type CSSProperties, type MouseEvent } from 'react';
import {
  DAYPART_LABELS,
  DAYPART_ORDER,
  type Daypart,
  type Section,
  type Task,
} from '../model';
import { sortByOrder } from '../order';
import { currentDaypart, inferSuggestedMinutes } from '../timebox';
import { taskPointValue } from '../momentum';
import type { usePomodoro } from '../usePomodoro';

type Pomodoro = ReturnType<typeof usePomodoro>;

const DAYPART_ICON: Record<Daypart, typeof Sun> = {
  morning: Sunrise,
  afternoon: Sun,
  evening: Moon,
};

export function RoutineCard({
  section,
  tasks,
  nowMin,
  pomodoro,
  onToggleTask,
  onResetChecklist,
  onAddTask,
  onEditTask,
}: {
  section: Section;
  tasks: Task[];
  nowMin: number;
  pomodoro: Pomodoro;
  onToggleTask: (task: Task, origin: { x: number; y: number }) => void;
  onResetChecklist: (section: Section) => void;
  onAddTask: (sectionId: string, title: string, daypart?: Daypart) => void;
  onEditTask: (task: Task) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const liveTasks = sortByOrder(tasks.filter((task) => task.sectionId === section.id && !task.deleted));
  const total = liveTasks.length;
  const doneCount = liveTasks.filter((task) => task.done).length;
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
  const allDone = total > 0 && doneCount === total;
  const activePart = currentDaypart(nowMin);

  const hasDayparts = liveTasks.some((task) => task.daypart !== undefined);
  const groups: Array<{ key: string; daypart?: Daypart; label: string; items: Task[] }> = [];
  if (hasDayparts) {
    for (const part of DAYPART_ORDER) {
      const items = liveTasks.filter((task) => task.daypart === part);
      if (items.length > 0) {
        groups.push({ key: part, daypart: part, label: DAYPART_LABELS[part], items });
      }
    }
    const unassigned = liveTasks.filter((task) => !task.daypart);
    if (unassigned.length > 0) {
      groups.push({ key: 'anytime', label: 'Anytime', items: unassigned });
    }
  } else {
    groups.push({ key: 'all', label: '', items: liveTasks });
  }

  function handleCheckClick(event: MouseEvent<HTMLButtonElement>, task: Task) {
    const rect = event.currentTarget.getBoundingClientRect();
    onToggleTask(task, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }

  function submitDraft(key: string, daypart?: Daypart) {
    const value = (drafts[key] ?? '').trim();
    if (!value) return;
    onAddTask(section.id, value, daypart);
    setDrafts((prev) => ({ ...prev, [key]: '' }));
  }

  return (
    <section
      className={`routine-card${allDone ? ' is-complete' : ''}`}
      style={{ '--card-accent': section.color } as CSSProperties}
    >
      <header className="routine-header">
        <div className="routine-title-block">
          <div className="routine-title-row">
            <span className="routine-dot" aria-hidden="true" />
            <h3>{section.title}</h3>
            <span className={`routine-ratio${allDone ? ' is-complete' : ''}`}>
              {doneCount}/{total}
            </span>
          </div>
          <div className="routine-progress-track" aria-hidden="true">
            <div className="routine-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <button
          type="button"
          className="routine-reset-btn"
          disabled={doneCount === 0}
          onClick={() => onResetChecklist(section)}
          title="Log progress and uncheck every item for a fresh day"
        >
          <RotateCcw aria-hidden="true" /> Reset checklist
        </button>
      </header>

      {allDone && (
        <div className="routine-complete-banner" role="status">
          <Sparkles aria-hidden="true" />
          <span>All {total} complete — routine locked in for today.</span>
        </div>
      )}

      <div className="routine-groups">
        {groups.map((group) => {
          const groupDone = group.items.filter((item) => item.done).length;
          const groupComplete = group.items.length > 0 && groupDone === group.items.length;
          const isCurrent = group.daypart === activePart && !groupComplete;
          const Icon = group.daypart ? DAYPART_ICON[group.daypart] : null;
          return (
            <div
              key={group.key}
              className={`routine-group${group.daypart ? ` is-${group.daypart}` : ''}${groupComplete ? ' is-cleared' : ''}${isCurrent ? ' is-current' : ''}`}
            >
              {group.label && (
                <div className="routine-group-head">
                  <span className="routine-group-label">
                    {Icon && <Icon aria-hidden="true" />}
                    {group.label}
                    {isCurrent && <span className="live-pill">NOW</span>}
                  </span>
                  <span className="routine-group-count">
                    {groupComplete ? <><Check aria-hidden="true" /> Done</> : `${groupDone}/${group.items.length}`}
                  </span>
                </div>
              )}

              <ul className="routine-list">
                {group.items.map((task) => {
                  const suggested = inferSuggestedMinutes(task);
                  const hasExplicitDuration = /\b\d{1,3}\s*(?:-\s*)?(?:min|minute)/i.test(task.title) || task.durationMin !== undefined;
                  const running = pomodoro.isRunning(task.id);
                  const xp = taskPointValue(task);
                  return (
                    <li
                      key={task.id}
                      className={`routine-row${task.done ? ' is-done' : ''}${running ? ' is-running' : ''}`}
                    >
                      <button
                        type="button"
                        className="task-check"
                        role="checkbox"
                        aria-checked={task.done}
                        aria-label={task.done ? `Uncheck ${task.title}` : `Complete ${task.title}`}
                        onClick={(event) => handleCheckClick(event, task)}
                      >
                        <span className="task-bubble" />
                        <Check aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        className="routine-row-body"
                        onClick={(event) => handleCheckClick(event, task)}
                      >
                        <span className="routine-row-text">{task.title}</span>
                        {task.notes && <span className="routine-row-note">{task.notes}</span>}
                      </button>

                      <div className="routine-row-actions">
                        <span className="xp-chip" aria-hidden="true">+{xp}</span>
                        {hasExplicitDuration && (
                          <button
                            type="button"
                            className={`mini-timer-btn${running ? ' is-running' : ''}`}
                            aria-label={running ? 'Pause timer' : `Start ${suggested} minute timer`}
                            onClick={() => pomodoro.toggle(task.id, suggested)}
                          >
                            <Timer aria-hidden="true" />
                            <span>{suggested}m</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-button icon-button-quiet routine-edit-btn"
                          aria-label={`Edit ${task.title}`}
                          onClick={() => onEditTask(task)}
                        >
                          <Edit3 aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}

        <form
          className="routine-quick-add"
          onSubmit={(event) => {
            event.preventDefault();
            submitDraft('footer', hasDayparts ? activePart : undefined);
          }}
        >
          <Plus aria-hidden="true" />
          <input
            value={drafts.footer ?? ''}
            placeholder={hasDayparts ? `Add to ${DAYPART_LABELS[activePart]}…` : 'Add routine item…'}
            aria-label={`Add item to ${section.title}`}
            maxLength={400}
            onChange={(event) => setDrafts((prev) => ({ ...prev, footer: event.target.value }))}
          />
          {(drafts.footer ?? '').trim() && (
            <button type="submit" className="chip-button is-selected">Add</button>
          )}
        </form>
      </div>
    </section>
  );
}
