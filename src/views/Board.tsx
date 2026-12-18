import {
  CalendarClock,
  Check,
  Edit3,
  Ellipsis,
  GripVertical,
  ListChecks,
  Plus,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  DAYPART_LABELS,
  SLATE_COLORS,
  SLATE_COLOR_NAMES,
  STARTER_INBOX_ID,
  type Section,
  type SectionKind,
  type Task,
} from '../model';
import { sortByOrder } from '../order';
import type { SlateStore } from '../store';
import { formatDuration, formatTimeMin, inferSuggestedMinutes } from '../timebox';
import { useCompletion } from '../useCompletion';
import { useTaskDrag } from '../useTaskDrag';
import type { usePomodoro } from '../usePomodoro';

const TITLE_COMMIT_DELAY_MS = 300;

type Pomodoro = ReturnType<typeof usePomodoro>;

export function Board({
  sections,
  tasks,
  settings,
  pomodoro,
  renameSection,
  setSectionColor,
  setSectionKind,
  toggleSectionCollapsed,
  deleteSection,
  restoreSection,
  clearCompleted,
  resetChecklist,
  addTask,
  updateTask,
  toggleTask,
  moveTask,
  deleteTask,
  restoreTasks,
  onEditTask,
  onTaskToggled,
  pushUndo,
}: {
  sections: Section[];
  tasks: Task[];
  settings: { hideCompleted: boolean };
  pomodoro: Pomodoro;
  renameSection: SlateStore['renameSection'];
  setSectionColor: SlateStore['setSectionColor'];
  setSectionKind: SlateStore['setSectionKind'];
  toggleSectionCollapsed: SlateStore['toggleSectionCollapsed'];
  deleteSection: SlateStore['deleteSection'];
  restoreSection: SlateStore['restoreSection'];
  clearCompleted: SlateStore['clearCompleted'];
  resetChecklist: (section: Section) => void;
  addTask: SlateStore['addTask'];
  updateTask: SlateStore['updateTask'];
  toggleTask: SlateStore['toggleTask'];
  moveTask: SlateStore['moveTask'];
  deleteTask: SlateStore['deleteTask'];
  restoreTasks: SlateStore['restoreTasks'];
  onEditTask: (task: Task) => void;
  onTaskToggled: (task: Task, nowDone: boolean, origin: { x: number; y: number }) => void;
  pushUndo: (label: string, undo: () => void) => void;
}) {
  const [query, setQuery] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const lastCheckOriginRef = useRef<Map<string, { x: number; y: number }>>(new Map());

  // The completion module settles a toggle only after its animation ends, so
  // the row reflows into the done group after the sequence rather than during
  // it. When done flips true the task also moves to the end of its list; when
  // it flips false it moves ahead of the first done task.
  const settle = useCallback(
    (taskId: string, nowDone: boolean) => {
      const task = tasks.find((item) => item.id === taskId);
      toggleTask(taskId);
      if (!task) return;
      const origin = lastCheckOriginRef.current.get(taskId) ?? { x: window.innerWidth / 2, y: 120 };
      lastCheckOriginRef.current.delete(taskId);
      onTaskToggled(task, nowDone, origin);
      const sectionId = task.sectionId;
      if (nowDone) {
        moveTask(taskId, sectionId, null);
      } else {
        const firstDone = sortByOrder(
          tasks.filter((item) => item.sectionId === sectionId && item.done && !item.deleted && item.id !== taskId),
        )[0];
        moveTask(taskId, sectionId, firstDone ? firstDone.id : null);
      }
    },
    [tasks, toggleTask, moveTask, onTaskToggled],
  );

  const completion = useCompletion(settle);
  const drag = useTaskDrag(moveTask);

  // Focus a row created this render (Enter / Backspace flows): the row does not
  // exist when addTask returns, so we stash its id and focus it in an effect.
  useEffect(() => {
    if (!focusId) return;
    const input = document.querySelector<HTMLInputElement>(`input.task-text[data-task-id="${focusId}"]`);
    if (input) {
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }
    setFocusId(null);
  }, [focusId, tasks]);

  const needle = query.trim().toLowerCase();

  const liveSections = useMemo(
    () => sortByOrder(sections.filter((section) => !section.deleted)),
    [sections],
  );
  const liveTasks = useMemo(() => tasks.filter((task) => !task.deleted), [tasks]);
  const liveSectionIds = useMemo(
    () => new Set(liveSections.map((section) => section.id)),
    [liveSections],
  );

  function tasksForSection(sectionId: string): Task[] {
    const owned = sortByOrder(liveTasks.filter((task) => task.sectionId === sectionId));
    const open = owned.filter((task) => !task.done);
    const done = owned.filter((task) => task.done);
    const ordered = settings.hideCompleted ? open : [...open, ...done];
    if (!needle) return ordered;
    return ordered.filter((task) => task.title.toLowerCase().includes(needle));
  }

  // Orphan tasks: live tasks whose section is gone (tombstoned elsewhere). They
  // are unreachable otherwise, so they render in a trailing recovered list.
  const orphans = useMemo(() => {
    const found = sortByOrder(liveTasks.filter((task) => !liveSectionIds.has(task.sectionId)));
    if (!needle) return found;
    return found.filter((task) => task.title.toLowerCase().includes(needle));
  }, [liveTasks, liveSectionIds, needle]);

  const visibleSections = liveSections.filter((section) => {
    if (!needle) return true;
    return tasksForSection(section.id).length > 0;
  });

  const boardIsEmpty =
    visibleSections.every((section) => tasksForSection(section.id).length === 0) && orphans.length === 0;
  const emptyCopy = needle ? 'No matches' : 'Nothing here yet.';

  const rememberOrigin = useCallback((taskId: string, origin: { x: number; y: number }) => {
    lastCheckOriginRef.current.set(taskId, origin);
  }, []);

  return (
    <div className="board-inner">
      <label className="board-search">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          value={query}
          placeholder="Search tasks"
          aria-label="Search tasks"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      <div className="lists">
        {visibleSections.map((section) => (
          <ListCard
            key={section.id}
            section={section}
            tasks={tasksForSection(section.id)}
            allSectionTasks={liveTasks.filter((task) => task.sectionId === section.id)}
            drag={drag}
            completion={completion}
            pomodoro={pomodoro}
            renameSection={renameSection}
            setSectionColor={setSectionColor}
            setSectionKind={setSectionKind}
            toggleSectionCollapsed={toggleSectionCollapsed}
            deleteSection={deleteSection}
            restoreSection={restoreSection}
            clearCompleted={clearCompleted}
            resetChecklist={resetChecklist}
            addTask={addTask}
            updateTask={updateTask}
            deleteTask={deleteTask}
            restoreTasks={restoreTasks}
            pushUndo={pushUndo}
            setFocusId={setFocusId}
            allTasks={tasks}
            onEditTask={onEditTask}
            rememberOrigin={rememberOrigin}
          />
        ))}

        {orphans.length > 0 && (
          <section className="list is-recovered">
            <header className="list-head">
              <span className="list-dot" aria-hidden="true" />
              <span className="list-title-static">Recovered tasks</span>
              <span className="list-count">{orphans.length}</span>
            </header>
            <p className="list-recovered-note">
              These tasks lost their list on another device. Move them into a list to keep them.
            </p>
            <ul className="task-list">
              {orphans.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  drag={drag}
                  completion={completion}
                  pomodoro={pomodoro}
                  updateTask={updateTask}
                  deleteTask={deleteTask}
                  restoreTasks={restoreTasks}
                  addTask={addTask}
                  pushUndo={pushUndo}
                  setFocusId={setFocusId}
                  siblings={orphans}
                  onEditTask={onEditTask}
                  rememberOrigin={rememberOrigin}
                />
              ))}
            </ul>
          </section>
        )}
      </div>

      {boardIsEmpty && <p className="board-empty">{emptyCopy}</p>}
    </div>
  );
}

type DragApi = ReturnType<typeof useTaskDrag>;
type CompletionApi = ReturnType<typeof useCompletion>;

function ListCard({
  section,
  tasks,
  allSectionTasks,
  drag,
  completion,
  pomodoro,
  renameSection,
  setSectionColor,
  setSectionKind,
  toggleSectionCollapsed,
  deleteSection,
  restoreSection,
  clearCompleted,
  resetChecklist,
  addTask,
  updateTask,
  deleteTask,
  restoreTasks,
  pushUndo,
  setFocusId,
  allTasks,
  onEditTask,
  rememberOrigin,
}: {
  section: Section;
  tasks: Task[];
  allSectionTasks: Task[];
  drag: DragApi;
  completion: CompletionApi;
  pomodoro: Pomodoro;
  renameSection: SlateStore['renameSection'];
  setSectionColor: SlateStore['setSectionColor'];
  setSectionKind: SlateStore['setSectionKind'];
  toggleSectionCollapsed: SlateStore['toggleSectionCollapsed'];
  deleteSection: SlateStore['deleteSection'];
  restoreSection: SlateStore['restoreSection'];
  clearCompleted: SlateStore['clearCompleted'];
  resetChecklist: (section: Section) => void;
  addTask: SlateStore['addTask'];
  updateTask: SlateStore['updateTask'];
  deleteTask: SlateStore['deleteTask'];
  restoreTasks: SlateStore['restoreTasks'];
  pushUndo: (label: string, undo: () => void) => void;
  setFocusId: (id: string) => void;
  allTasks: Task[];
  onEditTask: (task: Task) => void;
  rememberOrigin: (taskId: string, origin: { x: number; y: number }) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [title, setTitle] = useState(section.title);
  const [addValue, setAddValue] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const canDelete = section.id !== STARTER_INBOX_ID;
  const collapsed = section.collapsed;
  const totalCount = allSectionTasks.length;
  const doneCountAll = allSectionTasks.filter((task) => task.done).length;
  const progressPct = totalCount > 0 ? Math.round((doneCountAll / totalCount) * 100) : 0;
  const allDone = totalCount > 0 && doneCountAll === totalCount;

  // Never overwrite the title field while it is focused: an incoming sync would
  // wipe what the user is typing.
  useEffect(() => {
    if (document.activeElement !== titleRef.current) setTitle(section.title);
  }, [section.title]);

  // Popover dismissal: outside pointerdown, Escape, and selection all close the
  // menu and return focus to its trigger.
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    }
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
    menuTriggerRef.current?.focus();
  }

  function commitTitle() {
    const next = title.trim();
    if (next && next !== section.title) renameSection(section.id, next);
    else if (!next) setTitle(section.title);
  }

  function addTaskToList(afterTaskId?: string) {
    const id = addTask(section.id, '', afterTaskId ? { afterTaskId } : undefined);
    if (id) setFocusId(id);
  }

  function handleDeleteList() {
    const taskIds = allTasks.filter((task) => task.sectionId === section.id && !task.deleted).map((task) => task.id);
    deleteSection(section.id);
    pushUndo(`Deleted “${section.title || 'list'}”`, () => restoreSection(section.id, taskIds));
  }

  // `tasks` is the visible list, so it omits rows hidden by search or
  // "hide checked". Clear still removes every completed task in the section.
  const doneCount = allTasks.filter((task) => task.sectionId === section.id && task.done && !task.deleted).length;
  const firstTaskId = tasks.length > 0 ? tasks[0].id : null;
  const droppingHere = drag.dropTarget?.sectionId === section.id;
  const droppingAtEnd = droppingHere && drag.dropTarget?.beforeTaskId === null && tasks.length > 0;
  // A drop at position 0: before the first row, or onto an empty/collapsed list
  // (which the drop-target module reports as beforeTaskId === null with no rows).
  const droppingAtStart =
    droppingHere &&
    (drag.dropTarget?.beforeTaskId === firstTaskId ||
      ((collapsed || tasks.length === 0) && drag.dropTarget?.beforeTaskId === null));

  return (
    // `data-drop-section` is also mirrored here on the wrapper, not only on
    // `ul.task-list`: `resolveDropFromPoint` resolves a hit to its nearest
    // `[data-drop-section]` ANCESTOR before honouring `data-drop-start`, and the
    // header is a sibling of the task list, so without this a drop onto the
    // header (position 0 / empty / collapsed list) would find no section and be
    // dropped. See the report's deviation note.
    <section className={`list${allDone ? ' is-complete' : ''}`} data-drop-section={section.id} style={{ '--card-accent': section.color } as React.CSSProperties}>
      <header
        className={`list-head${droppingAtStart ? ' drop-start' : ''}`}
        data-drop-start=""
        onClick={(event) => {
          // Click on the header background toggles collapse; controls stop
          // propagation so they are not swallowed.
          if (event.target === event.currentTarget) toggleSectionCollapsed(section.id);
        }}
      >
        <button
          type="button"
          className="list-dot"
          aria-label="List colour"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          style={{ color: section.color }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            setMenuOpen((open) => !open);
          }}
        />
        <input
          ref={titleRef}
          className="list-title"
          data-section-id={section.id}
          value={title}
          placeholder="Untitled list"
          aria-label="List name"
          maxLength={200}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commitTitle}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitTitle();
              event.currentTarget.blur();
            }
          }}
        />
        {section.kind === 'routine' && <span className="kind-pill"><ListChecks aria-hidden="true" /></span>}
        {section.kind === 'timeline' && <span className="kind-pill"><CalendarClock aria-hidden="true" /></span>}
        <span className={`list-count${allDone ? ' is-complete' : ''}`}>
          {totalCount > 0 ? `${doneCountAll}/${totalCount}` : '0'}
        </span>
        <div className="list-actions">
          <button
            type="button"
            className="icon-button icon-button-quiet"
            aria-label={`Add task to ${section.title || 'list'}`}
            onClick={(event) => {
              event.stopPropagation();
              addTaskToList();
            }}
          >
            <Plus aria-hidden="true" />
          </button>
          <div className="list-menu" ref={menuRef}>
            <button
              type="button"
              ref={menuTriggerRef}
              className="icon-button icon-button-quiet"
              aria-label="List actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(event) => {
                event.stopPropagation();
                setMenuOpen((open) => !open);
              }}
            >
              <Ellipsis aria-hidden="true" />
            </button>
            {menuOpen && (
              <div className="list-menu-popover" role="menu">
                <div className="list-menu-colors">
                  {SLATE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="list-color-swatch"
                      style={{ color }}
                      aria-label={SLATE_COLOR_NAMES[color] ?? color}
                      aria-pressed={section.color === color}
                      onClick={() => {
                        setSectionColor(section.id, color);
                        closeMenu();
                      }}
                    />
                  ))}
                </div>
                <div className="list-menu-kinds">
                  {([
                    { id: undefined, label: 'Checklist' },
                    { id: 'routine' as SectionKind, label: 'Daily routine' },
                    { id: 'timeline' as SectionKind, label: 'Timebox list' },
                  ] as const).map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      className={`chip-button${section.kind === option.id ? ' is-selected' : ''}`}
                      onClick={() => {
                        setSectionKind(section.id, option.id);
                        closeMenu();
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="list-menu-item"
                  role="menuitem"
                  onClick={() => {
                    toggleSectionCollapsed(section.id);
                    closeMenu();
                  }}
                >
                  {collapsed ? 'Expand' : 'Collapse'}
                </button>
                <button
                  type="button"
                  className="list-menu-item"
                  role="menuitem"
                  disabled={doneCountAll === 0}
                  onClick={() => {
                    closeMenu();
                    resetChecklist(section);
                  }}
                >
                  <RotateCcw aria-hidden="true" /> Reset checklist
                </button>
                <button
                  type="button"
                  className="list-menu-item"
                  role="menuitem"
                  disabled={doneCountAll === 0}
                  onClick={() => {
                    // `tasks` is the search-filtered list; the deleted IDs come
                    // back from the store so Undo restores hidden matches too.
                    const doneIds = clearCompleted(section.id);
                    closeMenu();
                    pushUndo('Cleared checked tasks', () => restoreTasks(doneIds));
                  }}
                >
                  Clear checked
                </button>
                {canDelete ? (
                  <button
                    type="button"
                    className="list-menu-item list-menu-danger"
                    role="menuitem"
                    onClick={() => {
                      closeMenu();
                      handleDeleteList();
                    }}
                  >
                    Delete list
                  </button>
                ) : (
                  <button type="button" className="list-menu-item" role="menuitem" disabled title="The Inbox is a fixed list and cannot be deleted.">
                    Delete list (Inbox is fixed)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      {totalCount > 0 && (
        <div className="list-progress-strip" aria-hidden="true">
          <div className="list-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      )}

      {!collapsed && (
        <ul className={`task-list${droppingAtEnd ? ' drop-end' : ''}`} data-drop-section={section.id}>
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              drag={drag}
              completion={completion}
              pomodoro={pomodoro}
              updateTask={updateTask}
              deleteTask={deleteTask}
              restoreTasks={restoreTasks}
              addTask={addTask}
              pushUndo={pushUndo}
              setFocusId={setFocusId}
              siblings={tasks}
              onEditTask={onEditTask}
              rememberOrigin={rememberOrigin}
            />
          ))}
          <li className="task-add">
            <button
              type="button"
              aria-label={`Add task to ${section.title || 'list'}`}
              onClick={() => {
                if (addValue.trim()) {
                  addTask(section.id, addValue.trim());
                  setAddValue('');
                } else {
                  addTaskToList();
                }
              }}
            >
              <Plus aria-hidden="true" />
            </button>
            <input
              className="task-add-input"
              value={addValue}
              placeholder="Add a task"
              aria-label={`Add task to ${section.title || 'list'}`}
              maxLength={400}
              onChange={(event) => setAddValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  const value = addValue.trim();
                  if (value) {
                    addTask(section.id, value);
                    setAddValue('');
                  }
                }
              }}
            />
          </li>
        </ul>
      )}
    </section>
  );
}

function TaskRow({
  task,
  drag,
  completion,
  pomodoro,
  updateTask,
  deleteTask,
  restoreTasks,
  addTask,
  pushUndo,
  setFocusId,
  siblings,
  onEditTask,
  rememberOrigin,
}: {
  task: Task;
  drag: DragApi;
  completion: CompletionApi;
  pomodoro: Pomodoro;
  updateTask: SlateStore['updateTask'];
  deleteTask: SlateStore['deleteTask'];
  restoreTasks: SlateStore['restoreTasks'];
  addTask: SlateStore['addTask'];
  pushUndo: (label: string, undo: () => void) => void;
  setFocusId: (id: string) => void;
  siblings: Task[];
  onEditTask: (task: Task) => void;
  rememberOrigin: (taskId: string, origin: { x: number; y: number }) => void;
}) {
  const [text, setText] = useState(task.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const commitTimerRef = useRef<number>();

  // Do not resync the draft from props while the input is focused — an incoming
  // sync would otherwise wipe what the user is typing.
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(task.title);
  }, [task.title]);

  useEffect(() => () => window.clearTimeout(commitTimerRef.current), []);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    }
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  function scheduleCommit(next: string) {
    window.clearTimeout(commitTimerRef.current);
    commitTimerRef.current = window.setTimeout(() => {
      if (next !== task.title) updateTask(task.id, { title: next });
    }, TITLE_COMMIT_DELAY_MS);
  }

  function commitNow() {
    window.clearTimeout(commitTimerRef.current);
    if (text !== task.title) updateTask(task.id, { title: text });
  }

  function handleDelete() {
    setMenuOpen(false);
    deleteTask(task.id);
    pushUndo('Deleted task', () => restoreTasks([task.id]));
  }

  const dragging = drag.dragTaskId === task.id;
  const droppingBefore = drag.dropTarget?.beforeTaskId === task.id;
  const animating = completion.isAnimating(task.id);
  const session = pomodoro.runtime?.taskId === task.id ? pomodoro.runtime : null;
  const timerRunning = session !== null && !session.paused;
  const taskLabel = task.title.trim() || 'Untitled task';
  const tomatoes = task.pomodoroCompleted ?? 0;

  const suggested = inferSuggestedMinutes(task);
  const hasMeta = task.startMin !== undefined || task.daypart !== undefined || task.priority !== undefined;

  return (
    <li
      data-drop-task={task.id}
      className={`task-row${task.done ? ' is-done' : ''}${dragging ? ' is-dragging' : ''}${droppingBefore ? ' drop-before' : ''}${animating ? ' is-animating' : ''}`}
      onPointerDown={(event: ReactPointerEvent<HTMLLIElement>) => {
        // A mouse must not begin a press on the row: capturing a mouse pointer
        // here breaks caret placement and text selection in the input. Only the
        // grip drags with a mouse; touch/pen press-and-hold anywhere on the row.
        if (event.pointerType === 'mouse') return;
        drag.beginPress(event, task.id);
      }}
      onAnimationEnd={(event) => {
        // Every animation in the sequence bubbles up to this row, including the
        // ones on pseudo-elements. Settle only on the longest of them, or the
        // first to finish (fill-sweep at 180ms) would reflow the row while the
        // bubble and strikethrough are still running. Name is coupled to
        // styles.css; if it ever drifts, the module's fallback sweep still
        // settles the row, just 420ms later instead of 320ms.
        if (event.animationName !== 'check-spring') return;
        completion.onAnimationEnd(task.id);
      }}
    >
      <button
        type="button"
        className="task-check"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? `Mark ${taskLabel} as not done` : `Mark ${taskLabel} as done`}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (drag.wasConsumed()) return;
          const rect = event.currentTarget.getBoundingClientRect();
          rememberOrigin(task.id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
          completion.begin(task.id, !task.done);
        }}
      >
        <span className="task-bubble" />
        <Check aria-hidden="true" />
      </button>
      <span
        className="task-grip"
        aria-hidden="true"
        onPointerDown={(event) => {
          event.stopPropagation();
          drag.beginPress(event, task.id, { fromGrip: true });
        }}
      >
        <GripVertical aria-hidden="true" />
      </span>
      <div className="task-main">
        <span className="task-text-field">
          <input
            ref={inputRef}
            className="task-text"
            data-task-id={task.id}
            value={text}
            placeholder="Task"
            aria-label="Task"
            maxLength={400}
            onChange={(event) => {
              setText(event.target.value);
              scheduleCommit(event.target.value);
            }}
            onBlur={commitNow}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitNow();
                const id = addTask(task.sectionId, '', { afterTaskId: task.id });
                if (id) setFocusId(id);
              } else if (event.key === 'Backspace' && text.length === 0 && event.currentTarget.selectionStart === 0) {
                const index = siblings.findIndex((item) => item.id === task.id);
                const previous = siblings[index - 1];
                event.preventDefault();
                window.clearTimeout(commitTimerRef.current);
                deleteTask(task.id);
                if (previous) setFocusId(previous.id);
              }
            }}
          />
          <span className="task-strike" aria-hidden="true" />
        </span>
        {hasMeta && (
          <div className="task-meta-pills">
            {task.startMin !== undefined && (
              <button type="button" className="meta-pill is-time" onClick={() => onEditTask(task)}>
                {formatTimeMin(task.startMin)}{task.durationMin ? ` · ${formatDuration(task.durationMin)}` : ''}
              </button>
            )}
            {task.daypart && (
              <button type="button" className="meta-pill is-daypart" onClick={() => onEditTask(task)}>
                {DAYPART_LABELS[task.daypart]}
              </button>
            )}
            {task.priority && (
              <span className={`meta-pill is-prio-${task.priority}`}>{task.priority}</span>
            )}
          </div>
        )}
      </div>
      <div className="task-trailing" ref={menuRef}>
        {tomatoes > 0 && (
          <span className="task-tomatoes" aria-label={`${tomatoes} focus ${tomatoes === 1 ? 'session' : 'sessions'} done`}>
            {Array.from({ length: tomatoes }, (_, index) => (
              <span key={index} className="task-tomato" aria-hidden="true" />
            ))}
          </span>
        )}
        <button
          type="button"
          className={`task-timer${timerRunning ? ' is-running' : ''}`}
          aria-label={
            session
              ? (session.paused ? `Resume focus timer for ${taskLabel}` : `Pause focus timer for ${taskLabel}`)
              : `Start ${suggested}m focus timer for ${taskLabel}`
          }
          aria-pressed={timerRunning}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => pomodoro.toggle(task.id, suggested)}
        >
          <Timer aria-hidden="true" />
        </button>
        <button
          type="button"
          ref={menuTriggerRef}
          className="icon-button icon-button-quiet task-more"
          aria-label="Task actions"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Ellipsis aria-hidden="true" />
        </button>
        {menuOpen && (
          <div className="list-menu-popover" role="menu">
            <button
              type="button"
              className="list-menu-item"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onEditTask(task);
              }}
            >
              <Edit3 aria-hidden="true" /> Edit details & time
            </button>
            <button
              type="button"
              className="list-menu-item list-menu-danger"
              role="menuitem"
              onClick={handleDelete}
            >
              Delete task
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
