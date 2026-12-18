import {
  CalendarClock,
  ClipboardPaste,
  Flame,
  LayoutGrid,
  ListChecks,
  LoaderCircle,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Sun,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from './completion';
import { toDateKey } from './dates';
import { makeId, type Daypart, type Section, type Task } from './model';
import {
  activeComboCount,
  applyCompletionReward,
  auditDayRollover,
  computeStreakSummary,
  computeTodayStats,
  createDefaultMomentum,
  levelFromXp,
  loadMomentum,
  saveMomentum,
  syncTodayHistory,
  totalLifetimeXp,
  type MomentumState,
} from './momentum';
import { formatRemaining } from './pomodoro';
import {
  playCheckChime,
  playDayComplete,
  playSectionClear,
  playTimerDone,
  playUncheckTick,
} from './sound';
import { useSlateStore } from './store';
import { classifyTimebox, nowMinutesOfDay } from './timebox';
import { usePomodoro } from './usePomodoro';
import { useSlateSync } from './useSlateSync';
import { useViewportLock } from './useViewportLock';
import { Board } from './views/Board';
import { CelebrationLayer, type CelebrationBurst } from './views/CelebrationLayer';
import { ImportModal } from './views/ImportModal';
import { SettingsModal } from './views/SettingsModal';
import { StakesModal } from './views/StakesModal';
import { TaskEditorModal } from './views/TaskEditorModal';
import { TimeboxView } from './views/TimeboxView';
import { TodayView } from './views/TodayView';

type AppView = 'today' | 'timeline' | 'board';

const THEME_COLOR = { light: '#f4f6fb', dark: '#0b0e14' } as const;

const PHASE_LABELS = {
  focus: 'Focus',
  'short-break': 'Short break',
  'long-break': 'Long break',
} as const;

function readSettingsRoute(): boolean {
  const hash = window.location.hash.replace(/^#/, '');
  return hash === 'settings' || hash === 'profile';
}

export default function App() {
  useViewportLock();
  const store = useSlateStore();
  const sync = useSlateSync(store);
  const [momentum, setMomentum] = useState<MomentumState>(() => loadMomentum());
  const momentumRef = useRef(momentum);
  momentumRef.current = momentum;

  const updateMomentum = useCallback((updater: (prev: MomentumState) => MomentumState) => {
    setMomentum((prev) => {
      const next = updater(prev);
      if (next !== prev) saveMomentum(next);
      return next;
    });
  }, []);

  const handlePomodoroComplete = useCallback((taskId: string) => {
    store.countPomodoro(taskId);
    playTimerDone(momentumRef.current.soundEnabled);
    if (!prefersReducedMotion()) {
      const id = makeId('burst');
      setBursts((prev) => [
        ...prev.slice(-4),
        { id, x: window.innerWidth / 2, y: window.innerHeight - 110, label: 'Focus done +25 XP', tier: 'section' },
      ]);
      window.setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.id !== id));
      }, 1250);
    }
  }, [store.countPomodoro]);

  const pomodoro = usePomodoro(handlePomodoroComplete);

  const [view, setView] = useState<AppView>('today');
  const [importOpen, setImportOpen] = useState(false);
  const [stakesOpen, setStakesOpen] = useState(false);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(readSettingsRoute);
  const [bursts, setBursts] = useState<CelebrationBurst[]>([]);
  const [toast, setToast] = useState<{ label: string; undo?: () => void } | null>(null);
  const toastTimerRef = useRef<number>();
  const newMenuRef = useRef<HTMLDivElement>(null);

  // Live clock (updates every 20s so playhead & countdowns stay accurate).
  const [nowDate, setNowDate] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 20_000);
    return () => window.clearInterval(id);
  }, []);
  const nowMin = nowMinutesOfDay(nowDate);
  const todayKey = toDateKey(nowDate);

  const [systemTheme, setSystemTheme] = useState<'dark' | 'light'>(() => (
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  ));
  const themePreference = store.state?.settings.theme;
  const resolvedTheme = themePreference === 'dark' || themePreference === 'light'
    ? themePreference
    : systemTheme;

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const updateSystemTheme = () => setSystemTheme(media.matches ? 'dark' : 'light');
    media.addEventListener('change', updateSystemTheme);
    return () => media.removeEventListener('change', updateSystemTheme);
  }, []);

  useEffect(() => {
    const onHash = () => setSettingsOpen(readSettingsRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!store.state) return;
    document.documentElement.dataset.theme = resolvedTheme;
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute(
      'content',
      THEME_COLOR[resolvedTheme],
    );
  }, [resolvedTheme, Boolean(store.state)]);

  useEffect(() => () => window.clearTimeout(toastTimerRef.current), []);

  useEffect(() => {
    if (!newMenuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (newMenuRef.current && !newMenuRef.current.contains(event.target as Node)) {
        setNewMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setNewMenuOpen(false);
    }
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [newMenuOpen]);

  // Derived stats & daily history sync.
  const tasks = store.state?.tasks ?? [];
  const sections = store.state?.sections ?? [];
  const stats = useMemo(() => computeTodayStats(tasks, nowMin), [tasks, nowMin]);

  useEffect(() => {
    if (!store.state) return;
    updateMomentum((prev) => {
      const audited = auditDayRollover(prev, todayKey);
      return syncTodayHistory(audited, todayKey, stats);
    });
  }, [Boolean(store.state), todayKey, stats, updateMomentum]);

  const totalXp = totalLifetimeXp(momentum, todayKey, stats.earnedXp);
  const level = useMemo(() => levelFromXp(totalXp), [totalXp]);
  const streak = useMemo(
    () => computeStreakSummary(momentum, todayKey, stats.pct, stats.total > 0, nowMin),
    [momentum, todayKey, stats.pct, stats.total, nowMin],
  );
  const comboCount = activeComboCount(momentum, nowDate.getTime());

  const showToast = useCallback((label: string, undoAction?: () => void) => {
    window.clearTimeout(toastTimerRef.current);
    setToast({ label, undo: undoAction });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5500);
  }, []);

  const pushUndo = useCallback((label: string, undoAction: () => void) => {
    showToast(label, undoAction);
  }, [showToast]);

  const spawnBurst = useCallback((origin: { x: number; y: number }, label: string, tier: CelebrationBurst['tier']) => {
    if (prefersReducedMotion()) return;
    const id = makeId('burst');
    setBursts((prev) => [...prev.slice(-5), { id, x: origin.x, y: origin.y, label, tier }]);
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => item.id !== id));
    }, tier === 'perfect' ? 1450 : 1050);
  }, []);

  const celebrateTaskCheck = useCallback((task: Task, nowDone: boolean, origin: { x: number; y: number }) => {
    const currentMomentum = momentumRef.current;
    if (!nowDone) {
      playUncheckTick(currentMomentum.soundEnabled);
      return;
    }
    const allLive = (store.state?.tasks ?? []).filter((item) => !item.deleted);
    const simulatedDoneIds = new Set(allLive.filter((item) => item.done).map((item) => item.id));
    simulatedDoneIds.add(task.id);

    const section = (store.state?.sections ?? []).find((item) => item.id === task.sectionId);
    const sectionTasks = allLive.filter((item) => item.sectionId === task.sectionId);
    const sectionCleared = sectionTasks.length > 1 && sectionTasks.every((item) => simulatedDoneIds.has(item.id));

    let daypartCleared = false;
    let daypartLabel: string | undefined;
    if (task.daypart && !sectionCleared) {
      const partTasks = sectionTasks.filter((item) => item.daypart === task.daypart);
      daypartCleared = partTasks.length > 1 && partTasks.every((item) => simulatedDoneIds.has(item.id));
      daypartLabel = task.daypart[0].toUpperCase() + task.daypart.slice(1);
    }

    const allCleared = allLive.length > 0 && allLive.every((item) => simulatedDoneIds.has(item.id));
    const recovered = classifyTimebox({ ...task, done: false }, nowMinutesOfDay()) === 'slipped';

    const reward = applyCompletionReward(currentMomentum, task, Date.now(), {
      sectionCleared,
      sectionLabel: section?.title,
      daypartCleared,
      daypartLabel,
      allCleared,
      recovered,
    });

    updateMomentum(() => reward.nextMomentum);
    spawnBurst(origin, reward.label, reward.tier);

    if (reward.tier === 'perfect') playDayComplete(currentMomentum.soundEnabled);
    else if (reward.tier === 'section') playSectionClear(currentMomentum.soundEnabled);
    else playCheckChime(currentMomentum.soundEnabled, reward.comboCount);
  }, [store.state, updateMomentum, spawnBurst]);

  const handleToggleTask = useCallback((task: Task, origin: { x: number; y: number }) => {
    const nextDone = !task.done;
    store.toggleTask(task.id);
    celebrateTaskCheck(task, nextDone, origin);
  }, [store.toggleTask, celebrateTaskCheck]);

  const handleResetChecklist = useCallback((section: Section) => {
    const doneIds = store.resetChecklist(section.id);
    if (!doneIds.length) return;
    updateMomentum((prev) => syncTodayHistory(prev, todayKey, stats));
    pushUndo(`Reset “${section.title}” (${doneIds.length} unchecked)`, () => store.setTasksDone(doneIds, true));
  }, [store.resetChecklist, store.setTasksDone, updateMomentum, todayKey, stats, pushUndo]);

  const handleAddRoutineTask = useCallback((sectionId: string, title: string, daypart?: Daypart) => {
    store.addTask(sectionId, title, daypart ? { daypart } : undefined);
  }, [store.addTask]);

  const handleAddTimebox = useCallback((suggestedStartMin: number) => {
    const live = sections.filter((section) => !section.deleted);
    const target = live.find((section) => section.kind === 'timeline')
      ?? live.find((section) => section.kind !== 'routine')
      ?? live[0];
    const sectionId = target?.id ?? store.addSection('Daily timebox', 'timeline');
    if (!sectionId) return;
    const createdId = store.addTask(sectionId, 'Focus block', {
      startMin: suggestedStartMin,
      durationMin: 30,
      color: '#4e5d94',
    });
    if (createdId) setEditingTaskId(createdId);
  }, [sections, store.addSection, store.addTask]);

  const handleScheduleExisting = useCallback((task: Task, startMin: number) => {
    store.updateTask(task.id, { startMin, durationMin: task.durationMin ?? 30 });
    pushUndo(`Scheduled “${task.title || 'task'}”`, () => store.updateTask(task.id, { startMin: undefined, durationMin: undefined }));
  }, [store.updateTask, pushUndo]);

  const handleResetAll = useCallback(() => {
    const scope = sync.user ? 'across every signed-in device' : 'on this device';
    if (!window.confirm(`Clear all lists and tasks ${scope} and reset Slate to an empty Inbox?`)) return;
    store.resetState();
    showToast('Slate reset to an empty Inbox');
  }, [sync.user, store.resetState, showToast]);

  const createTypedSection = useCallback((kind?: 'routine' | 'timeline') => {
    setNewMenuOpen(false);
    const id = store.addSection('', kind);
    if (id && kind === 'timeline') {
      handleAddTimebox(Math.round(nowMinutesOfDay() / 15) * 15 % 1440);
      setView('timeline');
    } else if (id && kind === 'routine') {
      setView('today');
    } else if (id) {
      setView('board');
      setTimeout(() => {
        const title = document.querySelector<HTMLInputElement>(`input.list-title[data-section-id="${id}"]`);
        title?.focus();
        title?.select();
      }, 0);
    }
  }, [store.addSection, handleAddTimebox]);

  if (!store.state) {
    return (
      <div className="loading-screen" role="status">
        <span>Slate</span>
      </div>
    );
  }

  const state = store.state;
  const editingTask = editingTaskId ? state.tasks.find((task) => task.id === editingTaskId && !task.deleted) : undefined;
  const runtime = pomodoro.runtime;
  const timerTask = runtime ? state.tasks.find((task) => task.id === runtime.taskId) : undefined;
  const timerProgressPct = runtime && runtime.durationMs > 0
    ? Math.min(100, Math.max(0, Math.round(((runtime.durationMs - pomodoro.remaining) / runtime.durationMs) * 100)))
    : 0;

  return (
    <div className="app-shell">
      {sync.signingOut && (
        <div className="signout-scrim" role="alert" aria-busy="true">
          <LoaderCircle className="spin" aria-hidden="true" />
          <span>Finishing sync, then clearing this device…</span>
        </div>
      )}
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>

      <header className="app-bar">
        <div className="app-bar-left">
          <h1 className="app-title">Slate</h1>
          {stats.total > 0 && (
            <button
              type="button"
              className={`header-streak-pill${streak.atRisk ? ' is-at-risk' : ''}`}
              onClick={() => setStakesOpen(true)}
              aria-label={`Level ${level.level}, ${streak.current} day streak`}
            >
              <Flame aria-hidden="true" />
              <span>{streak.current}d</span>
              <span className="header-pill-sep">·</span>
              <Sparkles aria-hidden="true" />
              <span>L{level.level}</span>
            </button>
          )}
        </div>

        <nav className="view-switcher" aria-label="Workspace view">
          <button
            type="button"
            className={`view-tab${view === 'today' ? ' is-active' : ''}`}
            aria-pressed={view === 'today'}
            onClick={() => setView('today')}
          >
            <Sparkles aria-hidden="true" /> <span>Today</span>
          </button>
          <button
            type="button"
            className={`view-tab${view === 'timeline' ? ' is-active' : ''}`}
            aria-pressed={view === 'timeline'}
            onClick={() => setView('timeline')}
          >
            <CalendarClock aria-hidden="true" /> <span>Timebox</span>
          </button>
          <button
            type="button"
            className={`view-tab${view === 'board' ? ' is-active' : ''}`}
            aria-pressed={view === 'board'}
            onClick={() => setView('board')}
          >
            <LayoutGrid aria-hidden="true" /> <span>Lists</span>
          </button>
        </nav>

        <div className="app-bar-tools">
          <button
            type="button"
            className="icon-button icon-button-quiet"
            aria-label={momentum.soundEnabled ? 'Mute reward chimes' : 'Enable reward chimes'}
            aria-pressed={momentum.soundEnabled}
            onClick={() => updateMomentum((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
          >
            {momentum.soundEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>

          <div className="new-menu-wrap" ref={newMenuRef}>
            <button
              type="button"
              className="icon-button add-list"
              aria-label="Create new"
              aria-haspopup="menu"
              aria-expanded={newMenuOpen}
              onClick={() => setNewMenuOpen((open) => !open)}
            >
              <Plus aria-hidden="true" />
            </button>
            {newMenuOpen && (
              <div className="list-menu-popover new-menu-popover" role="menu">
                <button type="button" className="list-menu-item" role="menuitem" onClick={() => createTypedSection(undefined)}>
                  <LayoutGrid aria-hidden="true" /> New checklist
                </button>
                <button type="button" className="list-menu-item" role="menuitem" onClick={() => createTypedSection('routine')}>
                  <ListChecks aria-hidden="true" /> New daily routine
                </button>
                <button type="button" className="list-menu-item" role="menuitem" onClick={() => createTypedSection('timeline')}>
                  <CalendarClock aria-hidden="true" /> New timebox block
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="icon-button"
            aria-label="Paste schedule or tasks"
            title="Paste schedule or tasks"
            onClick={() => setImportOpen(true)}
          >
            <ClipboardPaste aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button icon-button-quiet icon-button-danger"
            aria-label="Reset all lists and tasks"
            title="Reset all lists and tasks"
            onClick={handleResetAll}
          >
            <RotateCcw aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-pressed={resolvedTheme === 'dark'}
            onClick={() => store.updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })}
          >
            {resolvedTheme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Settings"
            onClick={() => { window.location.hash = 'settings'; }}
          >
            <Settings2 aria-hidden="true" />
          </button>
        </div>
      </header>

      {store.storageWarning && (
        <div className="storage-warning" role="alert">
          <ShieldCheck aria-hidden="true" />
          <span>{store.storageWarning}</span>
          <button type="button" onClick={() => { window.location.hash = 'settings'; }}>Open settings</button>
        </div>
      )}

      <main id="main-content" className="board" tabIndex={-1}>
        {view === 'today' && (
          <div className="board-inner">
            <TodayView
              sections={state.sections}
              tasks={state.tasks}
              nowMin={nowMin}
              stats={stats}
              momentum={momentum}
              level={level}
              streak={streak}
              comboCount={comboCount}
              pomodoro={pomodoro}
              onToggleTask={handleToggleTask}
              onResetChecklist={handleResetChecklist}
              onAddTask={handleAddRoutineTask}
              onEditTask={(task) => setEditingTaskId(task.id)}
              onUpdateTask={store.updateTask}
              onAddTimebox={handleAddTimebox}
              onScheduleExisting={handleScheduleExisting}
              onOpenStakes={() => setStakesOpen(true)}
              onOpenImport={() => setImportOpen(true)}
              onCreateRoutine={() => createTypedSection('routine')}
              onOpenBoard={() => setView('board')}
            />
          </div>
        )}

        {view === 'timeline' && (
          <div className="board-inner">
            <TimeboxView
              tasks={state.tasks}
              sections={state.sections}
              nowMin={nowMin}
              pomodoro={pomodoro}
              onToggleTask={handleToggleTask}
              onEditTask={(task) => setEditingTaskId(task.id)}
              onUpdateTask={store.updateTask}
              onAddTimebox={handleAddTimebox}
              onScheduleExisting={handleScheduleExisting}
            />
          </div>
        )}

        {view === 'board' && (
          <Board
            sections={state.sections}
            tasks={state.tasks}
            settings={state.settings}
            pomodoro={pomodoro}
            renameSection={store.renameSection}
            setSectionColor={store.setSectionColor}
            setSectionKind={store.setSectionKind}
            toggleSectionCollapsed={store.toggleSectionCollapsed}
            deleteSection={store.deleteSection}
            restoreSection={store.restoreSection}
            clearCompleted={store.clearCompleted}
            resetChecklist={handleResetChecklist}
            addTask={store.addTask}
            updateTask={store.updateTask}
            toggleTask={store.toggleTask}
            moveTask={store.moveTask}
            deleteTask={store.deleteTask}
            restoreTasks={store.restoreTasks}
            onEditTask={(task) => setEditingTaskId(task.id)}
            onTaskToggled={celebrateTaskCheck}
            pushUndo={pushUndo}
          />
        )}
      </main>

      {runtime && (
        <div className="timer-bar">
          <span className="timer-bar-progress" style={{ width: `${timerProgressPct}%` }} aria-hidden="true" />
          <span className="timer-phase" role="status">{PHASE_LABELS[runtime.phase]}</span>
          <span className="timer-time">{formatRemaining(pomodoro.remaining)}</span>
          <span className="timer-task">{timerTask?.title.trim() || 'Untitled task'}</span>
          <button
            type="button"
            className="chip-button timer-extend"
            aria-label="Add 5 minutes"
            onClick={() => pomodoro.extend(5)}
          >
            +5m
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={runtime.paused ? 'Resume timer' : 'Pause timer'}
            onClick={() => pomodoro.toggle(runtime.taskId)}
          >
            {runtime.paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          </button>
          <button type="button" className="icon-button" aria-label="Skip phase" onClick={() => pomodoro.skip()}>
            <SkipForward aria-hidden="true" />
          </button>
          <button type="button" className="icon-button" aria-label="Stop timer" onClick={() => pomodoro.stop()}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      {toast && (
        <div className="undo-toast" role="status">
          <span>{toast.label}</span>
          {toast.undo && (
            <button
              type="button"
              className="undo-toast-action"
              onClick={() => {
                toast.undo?.();
                window.clearTimeout(toastTimerRef.current);
                setToast(null);
              }}
            >
              <Undo2 aria-hidden="true" /> Undo
            </button>
          )}
          <button
            type="button"
            className="icon-button icon-button-quiet"
            aria-label="Dismiss"
            onClick={() => {
              window.clearTimeout(toastTimerRef.current);
              setToast(null);
            }}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      <CelebrationLayer bursts={bursts} />

      {editingTask && (
        <TaskEditorModal
          task={editingTask}
          sections={state.sections}
          onUpdate={store.updateTask}
          onDelete={() => {
            const id = editingTask.id;
            store.deleteTask(id);
            pushUndo('Deleted task', () => store.restoreTasks([id]));
          }}
          onStartFocus={(minutes) => pomodoro.start(editingTask.id, minutes)}
          onClose={() => setEditingTaskId(null)}
        />
      )}

      {stakesOpen && (
        <StakesModal
          momentum={momentum}
          level={level}
          streak={streak}
          onUpdate={(patch) => updateMomentum((prev) => ({ ...prev, ...patch }))}
          onResetMomentum={() => {
            updateMomentum(() => createDefaultMomentum());
          }}
          onClose={() => setStakesOpen(false)}
        />
      )}

      {importOpen && (
        <ImportModal
          sections={state.sections}
          onClose={() => setImportOpen(false)}
          onImport={(lists, options) => {
            const count = store.importLists(lists, options);
            if (count > 0) {
              showToast(`Added ${count} item${count === 1 ? '' : 's'} to Slate`);
              setView('today');
            } else {
              showToast('Everything in that pack is already in Slate');
            }
            return count;
          }}
          onReplaceAll={(lists) => {
            const count = store.replaceWithLists(lists);
            showToast(`Replaced Slate with ${count} item${count === 1 ? '' : 's'}`);
            setView('today');
            return count;
          }}
          onResetAll={() => {
            store.resetState();
            showToast('Slate reset to an empty Inbox');
          }}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          state={state}
          storageMode={store.storageMode}
          updateSettings={store.updateSettings}
          replaceState={store.replaceState}
          resetState={store.resetState}
          sync={sync}
          onClose={() => { window.location.hash = ''; }}
        />
      )}
    </div>
  );
}
