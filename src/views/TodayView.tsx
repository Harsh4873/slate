import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Flame,
  ListChecks,
  Play,
  Plus,
  Shield,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import type { CSSProperties, MouseEvent } from 'react';
import { useMemo } from 'react';
import { DAYPART_LABELS, type Daypart, type Section, type Task } from '../model';
import { sortByOrder } from '../order';
import type { LevelInfo, MomentumState, StreakSummary, TodayStats } from '../momentum';
import { currentDaypart, dayCountdownLabel, inferSuggestedMinutes } from '../timebox';
import type { usePomodoro } from '../usePomodoro';
import { RoutineCard } from './RoutineCard';

type Pomodoro = ReturnType<typeof usePomodoro>;

function ProgressRing({ pct, complete }: { pct: number; complete: boolean }) {
  const radius = 31;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (Math.min(100, Math.max(0, pct)) / 100) * circumference;
  return (
    <div className={`progress-ring${complete ? ' is-complete' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 76 76">
        <circle className="ring-track" cx="38" cy="38" r={radius} />
        <circle
          className="ring-fill"
          cx="38"
          cy="38"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="ring-label">{pct}%</span>
    </div>
  );
}

export function TodayView({
  sections,
  tasks,
  nowMin,
  stats,
  momentum,
  level,
  streak,
  comboCount,
  pomodoro,
  onToggleTask,
  onResetChecklist,
  onAddTask,
  onEditTask,
  onOpenStakes,
  onOpenImport,
  onCreateRoutine,
  onOpenBoard,
}: {
  sections: Section[];
  tasks: Task[];
  nowMin: number;
  stats: TodayStats;
  momentum: MomentumState;
  level: LevelInfo;
  streak: StreakSummary;
  comboCount: number;
  pomodoro: Pomodoro;
  onToggleTask: (task: Task, origin: { x: number; y: number }) => void;
  onResetChecklist: (section: Section) => void;
  onAddTask: (sectionId: string, title: string, daypart?: Daypart) => void;
  onEditTask: (task: Task) => void;
  onOpenStakes: () => void;
  onOpenImport: () => void;
  onCreateRoutine: () => void;
  onOpenBoard: () => void;
}) {
  const liveSections = useMemo(
    () => sortByOrder(sections.filter((section) => !section.deleted)),
    [sections],
  );
  const liveTasks = useMemo(() => tasks.filter((task) => !task.deleted), [tasks]);

  const routineSections = useMemo(
    () => liveSections.filter((section) => (
      section.kind === 'routine'
      || liveTasks.some((task) => task.sectionId === section.id && task.daypart !== undefined)
    )),
    [liveSections, liveTasks],
  );

  const regularLists = useMemo(() => {
    const routineIds = new Set(routineSections.map((section) => section.id));
    return liveSections.filter((section) => !routineIds.has(section.id));
  }, [liveSections, routineSections]);

  const activePart = currentDaypart(nowMin);
  const spotlight = useMemo(() => {
    const routineIds = new Set(routineSections.map((section) => section.id));
    const openRoutine = sortByOrder(
      liveTasks.filter((task) => !task.done && routineIds.has(task.sectionId)),
    );
    const preferred = openRoutine.find((task) => task.daypart === activePart) ?? openRoutine[0];
    if (preferred) return preferred;
    return sortByOrder(liveTasks.filter((task) => !task.done))[0] ?? null;
  }, [routineSections, liveTasks, activePart]);

  function handleSpotlightCheck(event: MouseEvent<HTMLButtonElement>, task: Task) {
    const rect = event.currentTarget.getBoundingClientRect();
    onToggleTask(task, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }

  if (stats.total === 0) {
    return (
      <div className="today-empty">
        <div className="today-empty-card">
          <h2>Ready when you are</h2>
          <p>Start a daily routine checklist, paste a list, or open your boards.</p>
          <div className="today-empty-actions">
            <button type="button" className="button button-primary" onClick={onCreateRoutine}>
              <ListChecks aria-hidden="true" /> New daily routine
            </button>
            <button type="button" className="button button-secondary" onClick={onOpenImport}>
              <ClipboardPaste aria-hidden="true" /> Paste list
            </button>
            <button type="button" className="button button-secondary" onClick={onOpenBoard}>
              <Plus aria-hidden="true" /> Open lists
            </button>
          </div>
        </div>
      </div>
    );
  }

  const perfectDay = stats.total > 0 && stats.done === stats.total;

  return (
    <div className="today-view">
      <section className={`momentum-hud${perfectDay ? ' is-perfect' : ''}${streak.atRisk ? ' is-at-risk' : ''}`}>
        <div className="hud-primary">
          <ProgressRing pct={stats.pct} complete={perfectDay} />
          <div className="hud-summary">
            <div className="hud-headline">
              <strong>
                {perfectDay ? 'Perfect day!' : `${stats.done} of ${stats.total} done`}
              </strong>
              <span className="hud-countdown">{dayCountdownLabel(nowMin)}</span>
            </div>
            <div className="hud-level-row">
              <span className="level-pill">
                <Trophy aria-hidden="true" /> LVL {level.level}
              </span>
              <div className="xp-bar-track" aria-label={`${level.currentXp} of ${level.nextLevelXp} XP`}>
                <div className="xp-bar-fill" style={{ width: `${level.progressPct}%` }} />
              </div>
              <span className="xp-bar-label">{stats.earnedXp} XP</span>
            </div>
          </div>
        </div>

        <div className="hud-badges">
          <button type="button" className={`hud-chip is-streak${streak.atRisk ? ' is-pulsing' : ''}`} onClick={onOpenStakes}>
            <Flame aria-hidden="true" />
            <span>
              <strong>{streak.current}d</strong> {streak.atRisk ? 'At risk' : 'Streak'}
            </span>
          </button>

          <button type="button" className="hud-chip is-shield" onClick={onOpenStakes} title="Streak shields protect missed days">
            <Shield aria-hidden="true" />
            <span>
              <strong>{momentum.shields}/{momentum.maxShields}</strong> Shields
            </span>
          </button>

          {comboCount >= 2 && (
            <span className="hud-chip is-combo">
              <Zap aria-hidden="true" />
              <strong>{comboCount}×</strong> Combo
            </span>
          )}
        </div>

        <div className="week-dots" aria-label="Last 7 days">
          {streak.weekDots.map((dot) => (
            <span
              key={dot.dateKey}
              className={`week-dot is-${dot.status}`}
              title={`${dot.dateKey}: ${dot.status}`}
            >
              {dot.label}
            </span>
          ))}
        </div>

        {(momentum.stakeReward || momentum.stakePenalty) ? (
          <button type="button" className="stake-pledge-strip" onClick={onOpenStakes}>
            {momentum.stakeReward && (
              <span className="pledge-item is-reward">
                <Sparkles aria-hidden="true" /> Finish {momentum.dailyTargetPct}%: {momentum.stakeReward}
              </span>
            )}
            {momentum.stakePenalty && (
              <span className="pledge-item is-penalty">
                <AlertCircle aria-hidden="true" /> Miss: {momentum.stakePenalty}
              </span>
            )}
          </button>
        ) : (
          <button type="button" className="stake-pledge-cta" onClick={onOpenStakes}>
            Set a reward & stake for {momentum.dailyTargetPct}% today →
          </button>
        )}
      </section>

      {spotlight && (() => {
        const suggested = inferSuggestedMinutes(spotlight);
        const running = pomodoro.isRunning(spotlight.id);
        const accent = spotlight.color ?? '#2563eb';
        return (
          <section
            className="spotlight-card"
            style={{ '--spot-color': accent } as CSSProperties}
          >
            <div className="spotlight-top">
              <span className="live-pill is-soft">
                NEXT UP{spotlight.daypart ? ` · ${DAYPART_LABELS[spotlight.daypart].toUpperCase()}` : ''}
              </span>
            </div>

            <div className="spotlight-main">
              <div className="spotlight-text">
                <h2>{spotlight.title}</h2>
                {spotlight.notes && <p>{spotlight.notes}</p>}
              </div>
              <div className="spotlight-actions">
                <button
                  type="button"
                  className={`button ${running ? 'button-danger-soft' : 'button-primary'}`}
                  onClick={() => pomodoro.toggle(spotlight.id, suggested)}
                >
                  <Play aria-hidden="true" /> {running ? 'Pause' : `Focus ${suggested}m`}
                </button>
                <button
                  type="button"
                  className="button button-success"
                  onClick={(event) => handleSpotlightCheck(event, spotlight)}
                >
                  <Check aria-hidden="true" /> Done
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      <div className="today-stack">
        {routineSections.map((section) => (
          <RoutineCard
            key={section.id}
            section={section}
            tasks={liveTasks}
            nowMin={nowMin}
            pomodoro={pomodoro}
            onToggleTask={onToggleTask}
            onResetChecklist={onResetChecklist}
            onAddTask={onAddTask}
            onEditTask={onEditTask}
          />
        ))}

        {regularLists.map((section) => {
          const listTasks = sortByOrder(liveTasks.filter((task) => task.sectionId === section.id));
          if (listTasks.length === 0 && regularLists.length > 1) return null;
          const open = listTasks.filter((task) => !task.done);
          const done = listTasks.filter((task) => task.done);
          const ordered = [...open, ...done];
          const pct = listTasks.length > 0 ? Math.round((done.length / listTasks.length) * 100) : 0;
          return (
            <section
              key={section.id}
              className="compact-list-card"
              style={{ '--card-accent': section.color } as CSSProperties}
            >
              <header className="compact-list-head">
                <span className="routine-dot" aria-hidden="true" />
                <h3>{section.title}</h3>
                <span className="list-count">{done.length}/{listTasks.length}</span>
                <button type="button" className="text-link-button" onClick={onOpenBoard}>
                  Manage
                </button>
              </header>
              <div className="routine-progress-track" aria-hidden="true">
                <div className="routine-progress-fill" style={{ width: `${pct}%` }} />
              </div>
              {ordered.length === 0 ? (
                <p className="compact-list-empty">Nothing queued yet.</p>
              ) : (
                <ul className="routine-list">
                  {ordered.map((task) => (
                    <li key={task.id} className={`routine-row${task.done ? ' is-done' : ''}`}>
                      <button
                        type="button"
                        className="task-check"
                        role="checkbox"
                        aria-checked={task.done}
                        aria-label={task.done ? `Uncheck ${task.title}` : `Complete ${task.title}`}
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          onToggleTask(task, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
                        }}
                      >
                        <span className="task-bubble" />
                        <Check aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="routine-row-body"
                        onClick={() => onEditTask(task)}
                      >
                        <span className="routine-row-text">{task.title || 'Untitled task'}</span>
                      </button>
                      <span className="xp-chip">+{task.points ?? 10}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
