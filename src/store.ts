import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isDateKey, isTimestamp } from './dates';
import {
  createInitialState,
  isDaypart,
  isPriority,
  isSectionKind,
  makeId,
  DEFAULT_COLOR,
  type Daypart,
  type Section,
  type SectionKind,
  type SlateSettings,
  type SlateState,
  type Task,
  type TaskPriority,
  type ThemePreference,
} from './model';
import type { ImportedList } from './import-markdown';
import { clearMomentumStorage } from './momentum';
import { applyMoveTask } from './move-task';
import { needsRebalance, orderBetween, rebalanced, sortByOrder, ORDER_GAP } from './order';
import { mergeStates, stableStringify, timestampAfterState } from './sync-core';
import { isValidDurationMin, isValidStartMin } from './timebox';

const DATABASE_NAME = 'slate-todo';
const DATABASE_VERSION = 1;
const STORE_NAME = 'slate-state';
const STATE_KEY = 'current';
const LOCAL_KEY = 'slate-todo-state-v1';
const RECOVERY_PREFIX = 'slate-recovery';
const STORAGE_FORMAT = 'slate-v1';
const INDEXEDDB_SAVE_DELAY_MS = 180;

export type SlateMutation =
  | { type: 'sections'; sections: Section[] }
  | { type: 'tasks'; tasks: Task[] }
  | { type: 'settings'; settings: SlateSettings }
  | { type: 'replace'; state: SlateState };

export type SlateMutationListener = (mutation: SlateMutation) => void;

export type StorageMode = 'indexeddb' | 'localstorage';

export interface TaskExtras {
  due?: string;
  priority?: TaskPriority;
  afterTaskId?: string;
  daypart?: Daypart;
  startMin?: number;
  durationMin?: number;
  color?: string;
  points?: number;
}

export interface SlateStore {
  state: SlateState | null;
  storageMode: StorageMode;
  storageWarning?: string;
  addSection: (title: string, kind?: SectionKind) => string | undefined;
  renameSection: (sectionId: string, title: string) => void;
  setSectionColor: (sectionId: string, color: string) => void;
  setSectionKind: (sectionId: string, kind: SectionKind | undefined) => void;
  toggleSectionCollapsed: (sectionId: string) => void;
  moveSection: (sectionId: string, direction: -1 | 1) => void;
  deleteSection: (sectionId: string) => void;
  restoreSection: (sectionId: string, taskIds: string[]) => void;
  clearCompleted: (sectionId: string) => string[];
  resetChecklist: (sectionId: string) => string[];
  addTask: (sectionId: string, title: string, extras?: TaskExtras) => string | undefined;
  addTaskToNewSection: (sectionTitle: string, title: string, extras?: TaskExtras) => void;
  importLists: (lists: ImportedList[], options?: { skipDuplicates?: boolean }) => number;
  replaceWithLists: (lists: ImportedList[]) => number;
  updateTask: (
    taskId: string,
    patch: Partial<Pick<Task, 'title' | 'notes' | 'due' | 'priority' | 'sectionId' | 'daypart' | 'startMin' | 'durationMin' | 'color' | 'points'>>,
  ) => void;
  toggleTask: (taskId: string) => void;
  setTasksDone: (taskIds: string[], done: boolean) => void;
  countPomodoro: (taskId: string) => void;
  moveTask: (taskId: string, sectionId: string, beforeTaskId: string | null) => void;
  deleteTask: (taskId: string) => void;
  restoreTasks: (taskIds: string[]) => void;
  updateSettings: (patch: Partial<Pick<SlateSettings, 'theme' | 'hideCompleted'>>) => void;
  replaceState: (state: SlateState) => void;
  resetState: () => void;
  applySyncedState: (state: SlateState) => void;
  subscribeMutations: (listener: SlateMutationListener) => () => void;
  clearLocalData: () => Promise<void>;
}

export interface StorageEnvelope {
  storageFormat: typeof STORAGE_FORMAT;
  savedAt: string;
  state: SlateState;
}

/**
 * The exact shape Slate leaves in localStorage and IndexedDB. Everything the
 * app owns lives under `state`; the envelope itself only carries the format
 * marker and the save stamp. Other read-only surfaces (the launcher's Today
 * view) parse this, so it is built in one place and exported for fixtures.
 */
export function buildStorageEnvelope(state: SlateState, savedAt: Date = new Date()): StorageEnvelope {
  return { storageFormat: STORAGE_FORMAT, savedAt: savedAt.toISOString(), state };
}

interface StoredCandidate {
  state: SlateState;
  savedAt: number;
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

// Entity ids double as Firestore document ids, so ids from hand-edited
// backups must stay inside Firestore's document-id rules.
function isValidEntityId(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 200
    && value !== '.'
    && value !== '..'
    && !value.includes('/')
    && !/^__.*__$/.test(value);
}

function isTheme(value: unknown): value is ThemePreference {
  return value === 'dark' || value === 'light' || value === 'system';
}

function parseSection(value: unknown): Section | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!isValidEntityId(raw.id)) return null;
  if (typeof raw.title !== 'string') return null;
  if (!isTimestamp(raw.createdAt) || !isTimestamp(raw.updatedAt)) return null;
  if (typeof raw.order !== 'number' || !Number.isFinite(raw.order)) return null;
  return {
    id: raw.id,
    title: raw.title,
    color: isHexColor(raw.color) ? raw.color : DEFAULT_COLOR,
    order: raw.order,
    collapsed: raw.collapsed === true,
    ...(isSectionKind(raw.kind) ? { kind: raw.kind } : {}),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    ...(raw.deleted === true ? { deleted: true as const } : {}),
  };
}

function parsePoints(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 500) return undefined;
  return value;
}

function parseTask(value: unknown): Task | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!isValidEntityId(raw.id)) return null;
  // Orphan sectionIds are tolerated: collection snapshots arrive independently,
  // so a task can momentarily reference a section this device has not seen yet.
  if (typeof raw.sectionId !== 'string' || !raw.sectionId) return null;
  if (typeof raw.title !== 'string') return null;
  if (!isTimestamp(raw.createdAt) || !isTimestamp(raw.updatedAt)) return null;
  if (typeof raw.order !== 'number' || !Number.isFinite(raw.order)) return null;
  const points = parsePoints(raw.points);
  return {
    id: raw.id,
    sectionId: raw.sectionId,
    title: raw.title,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    done: raw.done === true,
    ...(isTimestamp(raw.completedAt) ? { completedAt: raw.completedAt } : {}),
    ...(isDateKey(raw.due) ? { due: raw.due } : {}),
    ...(isPriority(raw.priority) ? { priority: raw.priority } : {}),
    ...(typeof raw.pomodoroCompleted === 'number' && Number.isInteger(raw.pomodoroCompleted) && raw.pomodoroCompleted > 0
      ? { pomodoroCompleted: raw.pomodoroCompleted }
      : {}),
    ...(isDaypart(raw.daypart) ? { daypart: raw.daypart } : {}),
    ...(isValidStartMin(raw.startMin) ? { startMin: raw.startMin } : {}),
    ...(isValidDurationMin(raw.durationMin) ? { durationMin: raw.durationMin } : {}),
    ...(isHexColor(raw.color) ? { color: raw.color } : {}),
    ...(points !== undefined ? { points } : {}),
    order: raw.order,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    ...(raw.deleted === true ? { deleted: true as const } : {}),
  };
}

export function parseSlateState(value: unknown): SlateState {
  if (!value || typeof value !== 'object') throw new Error('Slate data must be an object.');
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1) throw new Error('Unsupported Slate data version.');
  if (!Array.isArray(raw.sections) || !Array.isArray(raw.tasks)) {
    throw new Error('Slate data is missing sections or tasks.');
  }
  // `blocks` from the retired schedule feature may still appear in stored
  // copies and old backups; it is deliberately ignored, never rejected.

  const settingsRaw = (raw.settings ?? {}) as Record<string, unknown>;
  const settings: SlateSettings = {
    // No stored preference means "follow the operating system", never a
    // hard-coded dark.
    theme: isTheme(settingsRaw.theme) ? settingsRaw.theme : 'system',
    hideCompleted: settingsRaw.hideCompleted === true,
    updatedAt: isTimestamp(settingsRaw.updatedAt) ? settingsRaw.updatedAt : new Date(0).toISOString(),
  };

  const sections: Section[] = [];
  const seenSections = new Set<string>();
  for (const item of raw.sections) {
    const section = parseSection(item);
    if (!section) throw new Error('Slate data contains an invalid section.');
    if (seenSections.has(section.id)) throw new Error('Slate data contains duplicate section ids.');
    seenSections.add(section.id);
    sections.push(section);
  }

  const tasks: Task[] = [];
  const seenTasks = new Set<string>();
  for (const item of raw.tasks) {
    const task = parseTask(item);
    if (!task) throw new Error('Slate data contains an invalid task.');
    if (seenTasks.has(task.id)) throw new Error('Slate data contains duplicate task ids.');
    seenTasks.add(task.id);
    tasks.push(task);
  }

  return {
    version: 1,
    settings,
    sections: sortByOrder(sections),
    tasks: sortByOrder(tasks),
  };
}

function parseEnvelope(rawValue: unknown): StoredCandidate | null {
  if (!rawValue || typeof rawValue !== 'object') return null;
  const envelope = rawValue as Partial<StorageEnvelope>;
  if (envelope.storageFormat === STORAGE_FORMAT && envelope.state) {
    const savedAt = Date.parse(envelope.savedAt ?? '');
    return {
      state: parseSlateState(envelope.state),
      savedAt: Number.isFinite(savedAt) ? savedAt : 0,
    };
  }
  // Bare state (no envelope) also loads, so hand-edited backups can be pasted in.
  return { state: parseSlateState(rawValue), savedAt: 0 };
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function readFromIndexedDb(): Promise<unknown> {
  const database = await openDatabase();
  if (!database) return null;
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(STATE_KEY);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function writeToIndexedDb(envelope: StorageEnvelope) {
  const database = await openDatabase();
  if (!database) throw new Error('IndexedDB is unavailable.');
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(envelope, STATE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

async function clearIndexedDbStore() {
  const database = await openDatabase();
  if (!database) return;
  try {
    await new Promise<void>((resolve) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).clear();
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } finally {
    database.close();
  }
}

function preserveCorruptCopy(key: string, rawText: string) {
  try {
    localStorage.setItem(`${RECOVERY_PREFIX}-${new Date().toISOString()}-${key}`, rawText);
  } catch {
    // Recovery copies are best-effort.
  }
}

/**
 * Pure transition behind `clearCompleted`: tombstones every completed task in
 * the section and returns the exact deleted IDs. The caller feeds those IDs
 * to `restoreTasks` for Undo, so deletion and Undo always share one ID set —
 * including tasks hidden by a search filter, which the visible list omits.
 */
export function applyClearCompleted(
  previous: SlateState,
  sectionId: string,
  now: string,
): { next: SlateState; deletedIds: string[] } {
  const deletedIds = previous.tasks
    .filter((task) => task.sectionId === sectionId && task.done && !task.deleted)
    .map((task) => task.id);
  if (!deletedIds.length) return { next: previous, deletedIds };
  const doomed = new Set(deletedIds);
  const tasks = previous.tasks.map((task) => (
    doomed.has(task.id) ? { ...task, deleted: true as const, updatedAt: now } : task
  ));
  return { next: { ...previous, tasks }, deletedIds };
}

/**
 * Pure transition behind `restoreTasks`: un-tombstones exactly the given IDs.
 */
export function applyRestoreTasks(previous: SlateState, taskIds: string[], now: string): SlateState {
  if (!taskIds.length) return previous;
  const ids = new Set(taskIds);
  let changed = false;
  const tasks = previous.tasks.map((task) => {
    if (!ids.has(task.id) || !task.deleted) return task;
    changed = true;
    const { deleted: _deleted, ...revived } = task;
    return { ...revived, updatedAt: now };
  });
  return changed ? { ...previous, tasks } : previous;
}

export function useSlateStore(): SlateStore {
  const [state, setState] = useState<SlateState | null>(null);
  const [storageMode, setStorageMode] = useState<StorageMode>('localstorage');
  const [storageWarning, setStorageWarning] = useState<string>();
  const stateRef = useRef<SlateState | null>(null);
  const hydratedRef = useRef(false);
  const persistenceSuspendedRef = useRef(false);
  const pendingLocalWritesRef = useRef(new Set<Promise<void>>());
  const mutationListenersRef = useRef(new Set<SlateMutationListener>());
  const saveTimerRef = useRef<number>();
  const lastSavedTextRef = useRef<string>();

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const candidates: StoredCandidate[] = [];
      let warning: string | undefined;

      let localText: string | null = null;
      try {
        localText = localStorage.getItem(LOCAL_KEY);
      } catch {
        localText = null;
      }
      if (localText) {
        try {
          const candidate = parseEnvelope(JSON.parse(localText));
          if (candidate) candidates.push(candidate);
        } catch {
          preserveCorruptCopy(LOCAL_KEY, localText);
          warning = 'A stored copy could not be read and was preserved for recovery.';
        }
      }

      try {
        const stored = await readFromIndexedDb();
        if (stored) {
          const candidate = parseEnvelope(stored);
          if (candidate) {
            candidate.savedAt += 0.5; // IndexedDB wins exact ties.
            candidates.push(candidate);
          }
        }
      } catch {
        warning = warning ?? 'The browser database copy could not be read; using the most recent readable copy.';
      }

      if (cancelled) return;

      candidates.sort((left, right) => right.savedAt - left.savedAt);
      // A first visit hydrates the starter state and then persists it, exactly
      // like any later load: opening Slate is what makes this device readable
      // to Slate itself and to the launcher's Today view. The save effect below
      // writes one envelope per hydration and is idempotent — re-saving the
      // same state only moves `savedAt`.
      const initial = candidates[0]?.state ?? createInitialState();
      hydratedRef.current = true;
      stateRef.current = initial;
      setState(initial);
      setStorageWarning(warning);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current || !state) return;
    if (persistenceSuspendedRef.current) return;

    // Another signed-out tab may have persisted since we last wrote; merging
    // per entity (updatedAt + tombstones) keeps whole-envelope saves from
    // clobbering that tab's work.
    let stateToPersist = state;
    try {
      const existingText = localStorage.getItem(LOCAL_KEY);
      if (existingText && existingText !== lastSavedTextRef.current) {
        const existing = parseEnvelope(JSON.parse(existingText));
        if (existing) {
          const merged = mergeStates(state, existing.state);
          if (stableStringify(merged) !== stableStringify(state)) stateToPersist = merged;
        }
      }
    } catch {
      // Unreadable foreign copies are handled by the load-time recovery path.
    }

    const envelope = buildStorageEnvelope(stateToPersist);

    let localSaved = false;
    try {
      const text = JSON.stringify(envelope);
      localStorage.setItem(LOCAL_KEY, text);
      lastSavedTextRef.current = text;
      localSaved = true;
    } catch {
      localSaved = false;
    }

    const persistToIndexedDb = () => {
      const write = writeToIndexedDb(envelope)
        .then(() => {
          setStorageMode('indexeddb');
          setStorageWarning(undefined);
        })
        .catch(() => {
          if (localSaved) setStorageMode('localstorage');
          else {
            setStorageWarning('This browser is blocking both local storage systems. Export any visible data before leaving this page.');
          }
        });
      const tracked = write.finally(() => pendingLocalWritesRef.current.delete(tracked));
      pendingLocalWritesRef.current.add(tracked);
    };

    if (localSaved) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(persistToIndexedDb, INDEXEDDB_SAVE_DELAY_MS);
      return () => window.clearTimeout(saveTimerRef.current);
    }
    persistToIndexedDb();
  }, [state]);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== LOCAL_KEY || !event.newValue || event.newValue === lastSavedTextRef.current) return;
      const current = stateRef.current;
      if (!current) return;
      try {
        const incoming = parseEnvelope(JSON.parse(event.newValue));
        if (!incoming) return;
        const merged = mergeStates(current, incoming.state);
        if (stableStringify(merged) === stableStringify(current)) return;
        // Re-saving the merged copy is harmless: the other tab's mirror merge
        // converges to the same state, so the exchange terminates.
        stateRef.current = merged;
        setState(merged);
      } catch {
        // A foreign tab wrote something unreadable; ignore and keep our copy.
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const emitMutation = useCallback((mutation: SlateMutation) => {
    mutationListenersRef.current.forEach((listener) => listener(mutation));
  }, []);

  const commit = useCallback((
    update: (previous: SlateState) => SlateState,
    describeMutations: (next: SlateState, previous: SlateState) => Array<SlateMutation | null>,
  ) => {
    const previous = stateRef.current;
    if (!previous) return;
    const next = update(previous);
    if (next === previous) return;
    stateRef.current = next;
    setState(next);
    for (const mutation of describeMutations(next, previous)) {
      if (mutation) emitMutation(mutation);
    }
  }, [emitMutation]);

  const changedTasksMutation = useCallback((next: SlateState, previous: SlateState): SlateMutation | null => {
    const previousById = new Map(previous.tasks.map((task) => [task.id, task]));
    const changed = next.tasks.filter((task) => previousById.get(task.id) !== task);
    return changed.length ? { type: 'tasks', tasks: changed } : null;
  }, []);

  const changedSectionsMutation = useCallback((next: SlateState, previous: SlateState): SlateMutation | null => {
    const previousById = new Map(previous.sections.map((section) => [section.id, section]));
    const changed = next.sections.filter((section) => previousById.get(section.id) !== section);
    return changed.length ? { type: 'sections', sections: changed } : null;
  }, []);

  const addSection = useCallback((title: string, kind?: SectionKind) => {
    const fallback = kind === 'routine' ? 'Daily routine' : kind === 'timeline' ? 'Daily timebox' : 'New list';
    const trimmed = title.trim() || fallback;
    let createdId: string | undefined;
    commit((previous) => {
      const now = timestampAfterState(previous);
      const live = previous.sections.filter((section) => !section.deleted);
      const lastOrder = live.length ? Math.max(...live.map((section) => section.order)) : 0;
      const section: Section = {
        id: makeId('section'),
        title: trimmed,
        color: kind === 'routine' ? '#5c8a6a' : kind === 'timeline' ? '#4e5d94' : DEFAULT_COLOR,
        order: lastOrder + ORDER_GAP,
        collapsed: false,
        ...(kind ? { kind } : {}),
        createdAt: now,
        updatedAt: now,
      };
      createdId = section.id;
      return { ...previous, sections: [...previous.sections, section] };
    }, (next, previous) => [changedSectionsMutation(next, previous)]);
    return createdId;
  }, [commit, changedSectionsMutation]);

  const patchSection = useCallback((sectionId: string, patch: Partial<Section>) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const sections = previous.sections.map((section) => {
        if (section.id !== sectionId || section.deleted) return section;
        changed = true;
        const nextSection: Section = { ...section, ...patch, updatedAt: now };
        if ('kind' in patch && patch.kind === undefined) delete nextSection.kind;
        return nextSection;
      });
      return changed ? { ...previous, sections } : previous;
    }, (next, previous) => [changedSectionsMutation(next, previous)]);
  }, [commit, changedSectionsMutation]);

  const renameSection = useCallback((sectionId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    patchSection(sectionId, { title: trimmed });
  }, [patchSection]);

  const setSectionColor = useCallback((sectionId: string, color: string) => {
    patchSection(sectionId, { color });
  }, [patchSection]);

  const setSectionKind = useCallback((sectionId: string, kind: SectionKind | undefined) => {
    patchSection(sectionId, { kind });
  }, [patchSection]);

  const toggleSectionCollapsed = useCallback((sectionId: string) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const sections = previous.sections.map((section) => {
        if (section.id !== sectionId || section.deleted) return section;
        changed = true;
        return { ...section, collapsed: !section.collapsed, updatedAt: now };
      });
      return changed ? { ...previous, sections } : previous;
    }, (next, previous) => [changedSectionsMutation(next, previous)]);
  }, [commit, changedSectionsMutation]);

  const moveSection = useCallback((sectionId: string, direction: -1 | 1) => {
    commit((previous) => {
      const live = sortByOrder(previous.sections.filter((section) => !section.deleted));
      const index = live.findIndex((section) => section.id === sectionId);
      const targetIndex = index + direction;
      if (index < 0 || targetIndex < 0 || targetIndex >= live.length) return previous;
      const now = timestampAfterState(previous);
      const current = live[index];
      const neighbour = live[targetIndex];
      if (current.order === neighbour.order) {
        // Equal orders (possible after a cross-device merge) make a swap a
        // no-op, so re-space the whole live sequence with the two exchanged.
        const sequence = [...live];
        sequence[index] = neighbour;
        sequence[targetIndex] = current;
        const assignments = rebalanced(sequence);
        const sections = previous.sections.map((section) => {
          const assigned = assignments.get(section.id);
          if (assigned === undefined || assigned === section.order) return section;
          return { ...section, order: assigned, updatedAt: now };
        });
        return { ...previous, sections };
      }
      const sections = previous.sections.map((section) => {
        if (section.id === current.id) return { ...section, order: neighbour.order, updatedAt: now };
        if (section.id === neighbour.id) return { ...section, order: current.order, updatedAt: now };
        return section;
      });
      return { ...previous, sections };
    }, (next, previous) => [changedSectionsMutation(next, previous)]);
  }, [commit, changedSectionsMutation]);

  const deleteSection = useCallback((sectionId: string) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const sections = previous.sections.map((section) => {
        if (section.id !== sectionId || section.deleted) return section;
        changed = true;
        return { ...section, deleted: true as const, updatedAt: now };
      });
      if (!changed) return previous;
      const tasks = previous.tasks.map((task) => (
        task.sectionId === sectionId && !task.deleted
          ? { ...task, deleted: true as const, updatedAt: now }
          : task
      ));
      return { ...previous, sections, tasks };
    }, (next, previous) => [
      changedSectionsMutation(next, previous),
      changedTasksMutation(next, previous),
    ]);
  }, [commit, changedSectionsMutation, changedTasksMutation]);

  // Undo for deleteSection: un-tombstones the section and exactly the tasks
  // the caller captured before deleting, with a fresh stamp so the restore
  // outranks the tombstones in every merge.
  const restoreSection = useCallback((sectionId: string, taskIds: string[]) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      const ids = new Set(taskIds);
      let changed = false;
      const sections = previous.sections.map((section) => {
        if (section.id !== sectionId || !section.deleted) return section;
        changed = true;
        const { deleted: _deleted, ...revived } = section;
        return { ...revived, updatedAt: now };
      });
      const tasks = previous.tasks.map((task) => {
        if (!ids.has(task.id) || !task.deleted) return task;
        changed = true;
        const { deleted: _deleted, ...revived } = task;
        return { ...revived, updatedAt: now };
      });
      return changed ? { ...previous, sections, tasks } : previous;
    }, (next, previous) => [
      changedSectionsMutation(next, previous),
      changedTasksMutation(next, previous),
    ]);
  }, [commit, changedSectionsMutation, changedTasksMutation]);

  const clearCompleted = useCallback((sectionId: string) => {
    let deletedIds: string[] = [];
    commit((previous) => {
      const result = applyClearCompleted(previous, sectionId, timestampAfterState(previous));
      deletedIds = result.deletedIds;
      return result.next;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
    return deletedIds;
  }, [commit, changedTasksMutation]);

  const resetChecklist = useCallback((sectionId: string) => {
    let previouslyDoneIds: string[] = [];
    commit((previous) => {
      const now = timestampAfterState(previous);
      const ids = previous.tasks
        .filter((task) => task.sectionId === sectionId && task.done && !task.deleted)
        .map((task) => task.id);
      if (!ids.length) return previous;
      previouslyDoneIds = ids;
      const targets = new Set(ids);
      const tasks = previous.tasks.map((task) => {
        if (!targets.has(task.id)) return task;
        const nextTask: Task = { ...task, done: false, updatedAt: now };
        delete nextTask.completedAt;
        return nextTask;
      });
      return { ...previous, tasks };
    }, (next, previous) => [changedTasksMutation(next, previous)]);
    return previouslyDoneIds;
  }, [commit, changedTasksMutation]);

  const buildTask = useCallback((previous: SlateState, sectionId: string, title: string, extras: TaskExtras | undefined, now: string): Task => {
    const siblings = sortByOrder(previous.tasks.filter((task) => task.sectionId === sectionId && !task.deleted));
    let order = (siblings.length ? siblings[siblings.length - 1].order : 0) + ORDER_GAP;
    if (extras?.afterTaskId) {
      const afterIndex = siblings.findIndex((task) => task.id === extras.afterTaskId);
      if (afterIndex >= 0) {
        const previousOrder = siblings[afterIndex].order;
        const nextOrder = afterIndex < siblings.length - 1 ? siblings[afterIndex + 1].order : undefined;
        if (!needsRebalance(previousOrder, nextOrder)) {
          order = orderBetween(previousOrder, nextOrder);
        }
      }
    }
    const points = parsePoints(extras?.points);
    return {
      id: makeId('task'),
      sectionId,
      title,
      notes: '',
      done: false,
      ...(extras?.due && isDateKey(extras.due) ? { due: extras.due } : {}),
      ...(extras?.priority ? { priority: extras.priority } : {}),
      ...(extras?.daypart && isDaypart(extras.daypart) ? { daypart: extras.daypart } : {}),
      ...(extras?.startMin !== undefined && isValidStartMin(extras.startMin) ? { startMin: extras.startMin } : {}),
      ...(extras?.durationMin !== undefined && isValidDurationMin(extras.durationMin) ? { durationMin: extras.durationMin } : {}),
      ...(extras?.color && isHexColor(extras.color) ? { color: extras.color } : {}),
      ...(points !== undefined ? { points } : {}),
      order,
      createdAt: now,
      updatedAt: now,
    };
  }, []);

  const addTask = useCallback((sectionId: string, title: string, extras?: TaskExtras) => {
    let createdId: string | undefined;
    commit((previous) => {
      const section = previous.sections.find((item) => item.id === sectionId && !item.deleted);
      if (!section) return previous;
      const now = timestampAfterState(previous);
      const task = buildTask(previous, sectionId, title.trim(), extras, now);
      createdId = task.id;
      return { ...previous, tasks: [...previous.tasks, task] };
    }, (next, previous) => [changedTasksMutation(next, previous)]);
    return createdId;
  }, [commit, buildTask, changedTasksMutation]);

  // Quick add into a section that does not exist yet: one commit creates the
  // section and its first task together so undo/sync never see a half state.
  const addTaskToNewSection = useCallback((sectionTitle: string, title: string, extras?: TaskExtras) => {
    const trimmedSection = sectionTitle.trim();
    const trimmed = title.trim();
    if (!trimmedSection || !trimmed) return;
    commit((previous) => {
      const now = timestampAfterState(previous);
      const live = previous.sections.filter((section) => !section.deleted);
      const lastOrder = live.length ? Math.max(...live.map((section) => section.order)) : 0;
      const section: Section = {
        id: makeId('section'),
        title: trimmedSection,
        color: DEFAULT_COLOR,
        order: lastOrder + ORDER_GAP,
        collapsed: false,
        createdAt: now,
        updatedAt: now,
      };
      const task = buildTask(previous, section.id, trimmed, extras, now);
      return { ...previous, sections: [...previous.sections, section], tasks: [...previous.tasks, task] };
    }, (next, previous) => [
      changedSectionsMutation(next, previous),
      changedTasksMutation(next, previous),
    ]);
  }, [commit, buildTask, changedSectionsMutation, changedTasksMutation]);

  // Bulk markdown import. Deliberately ONE commit for the whole paste: routing
  // each task through addTask would produce a commit, a render and a queued
  // Firestore mutation per task, which for a full day's outline is dozens of
  // each. An imported list whose title matches a live list appends to that list
  // rather than creating a second one with the same name.
  const importLists = useCallback((incoming: ImportedList[], options?: { skipDuplicates?: boolean }) => {
    let created = 0;
    const skipDuplicates = options?.skipDuplicates === true;
    commit((previous) => {
      const usable = incoming
        .map((list) => ({
          title: list.title.trim(),
          color: list.color,
          kind: list.kind,
          tasks: list.tasks.filter((task) => task.title.trim()),
        }))
        .filter((list) => list.title && list.tasks.length);
      if (!usable.length) return previous;

      const now = timestampAfterState(previous);
      const sections = [...previous.sections];
      const tasks = [...previous.tasks];
      const live = sections.filter((section) => !section.deleted);
      let sectionOrder = live.length ? Math.max(...live.map((section) => section.order)) : 0;

      for (const list of usable) {
        let targetIndex = sections.findIndex(
          (section) => !section.deleted && section.title.trim().toLowerCase() === list.title.toLowerCase(),
        );
        if (targetIndex < 0) {
          sectionOrder += ORDER_GAP;
          const createdSection: Section = {
            id: makeId('section'),
            title: list.title.slice(0, 200),
            color: list.color && isHexColor(list.color) ? list.color : DEFAULT_COLOR,
            order: sectionOrder,
            collapsed: false,
            ...(list.kind && isSectionKind(list.kind) ? { kind: list.kind } : {}),
            createdAt: now,
            updatedAt: now,
          };
          sections.push(createdSection);
          live.push(createdSection);
          targetIndex = sections.length - 1;
        } else {
          const existing = sections[targetIndex];
          const needsMeta = (list.kind && !existing.kind) || (list.color && existing.color === DEFAULT_COLOR && list.color !== DEFAULT_COLOR);
          if (needsMeta) {
            sections[targetIndex] = {
              ...existing,
              ...(list.kind && !existing.kind ? { kind: list.kind } : {}),
              ...(list.color && isHexColor(list.color) && existing.color === DEFAULT_COLOR ? { color: list.color } : {}),
              updatedAt: now,
            };
          }
        }

        const sectionId = sections[targetIndex].id;
        const siblings = tasks.filter((task) => task.sectionId === sectionId && !task.deleted);
        const existingTitles = new Set(siblings.map((task) => task.title.trim().toLowerCase()));
        let taskOrder = siblings.length ? Math.max(...siblings.map((task) => task.order)) : 0;

        for (const item of list.tasks) {
          const title = item.title.trim().slice(0, 400);
          if (skipDuplicates && existingTitles.has(title.toLowerCase())) continue;
          existingTitles.add(title.toLowerCase());
          taskOrder += ORDER_GAP;
          const points = parsePoints(item.points);
          tasks.push({
            id: makeId('task'),
            sectionId,
            title,
            notes: item.notes ?? '',
            done: item.done,
            ...(item.done ? { completedAt: now } : {}),
            ...(item.priority && isPriority(item.priority) ? { priority: item.priority } : {}),
            ...(item.daypart && isDaypart(item.daypart) ? { daypart: item.daypart } : {}),
            ...(item.startMin !== undefined && isValidStartMin(item.startMin) ? { startMin: item.startMin } : {}),
            ...(item.durationMin !== undefined && isValidDurationMin(item.durationMin) ? { durationMin: item.durationMin } : {}),
            ...(item.color && isHexColor(item.color) ? { color: item.color } : {}),
            ...(points !== undefined ? { points } : {}),
            order: taskOrder,
            createdAt: now,
            updatedAt: now,
          });
          created += 1;
        }
      }

      return { ...previous, sections, tasks };
    }, (next, previous) => [
      changedSectionsMutation(next, previous),
      changedTasksMutation(next, previous),
    ]);
    return created;
  }, [commit, changedSectionsMutation, changedTasksMutation]);

  const updateTask = useCallback((
    taskId: string,
    patch: Partial<Pick<Task, 'title' | 'notes' | 'due' | 'priority' | 'sectionId' | 'daypart' | 'startMin' | 'durationMin' | 'color' | 'points'>>,
  ) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const tasks = previous.tasks.map((task) => {
        if (task.id !== taskId || task.deleted) return task;
        const nextTask: Task = { ...task, ...patch, updatedAt: now };
        if (patch.due === undefined && 'due' in patch) delete nextTask.due;
        if (patch.priority === undefined && 'priority' in patch) delete nextTask.priority;
        if (patch.daypart === undefined && 'daypart' in patch) delete nextTask.daypart;
        if ('startMin' in patch && (patch.startMin === undefined || !isValidStartMin(patch.startMin))) {
          delete nextTask.startMin;
        }
        if ('durationMin' in patch && (patch.durationMin === undefined || !isValidDurationMin(patch.durationMin))) {
          delete nextTask.durationMin;
        }
        if ('color' in patch && (patch.color === undefined || !isHexColor(patch.color))) {
          delete nextTask.color;
        }
        if ('points' in patch) {
          const valid = parsePoints(patch.points);
          if (valid === undefined) delete nextTask.points;
          else nextTask.points = valid;
        }
        if (patch.title !== undefined) nextTask.title = patch.title;
        if (patch.sectionId && patch.sectionId !== task.sectionId) {
          const siblings = previous.tasks.filter((item) => item.sectionId === patch.sectionId && !item.deleted);
          nextTask.order = (siblings.length ? Math.max(...siblings.map((item) => item.order)) : 0) + ORDER_GAP;
        }
        changed = true;
        return nextTask;
      });
      return changed ? { ...previous, tasks } : previous;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
  }, [commit, changedTasksMutation]);

  const toggleTask = useCallback((taskId: string) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const tasks = previous.tasks.map((task) => {
        if (task.id !== taskId || task.deleted) return task;
        changed = true;
        const done = !task.done;
        const next: Task = { ...task, done, updatedAt: now };
        if (done) next.completedAt = now;
        else delete next.completedAt;
        return next;
      });
      return changed ? { ...previous, tasks } : previous;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
  }, [commit, changedTasksMutation]);

  const setTasksDone = useCallback((taskIds: string[], done: boolean) => {
    if (!taskIds.length) return;
    const targets = new Set(taskIds);
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const tasks = previous.tasks.map((task) => {
        if (!targets.has(task.id) || task.deleted || task.done === done) return task;
        changed = true;
        const next: Task = { ...task, done, updatedAt: now };
        if (done) next.completedAt = now;
        else delete next.completedAt;
        return next;
      });
      return changed ? { ...previous, tasks } : previous;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
  }, [commit, changedTasksMutation]);

  const countPomodoro = useCallback((taskId: string) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const tasks = previous.tasks.map((task) => {
        if (task.id !== taskId || task.deleted) return task;
        changed = true;
        return { ...task, pomodoroCompleted: (task.pomodoroCompleted ?? 0) + 1, updatedAt: now };
      });
      return changed ? { ...previous, tasks } : previous;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
  }, [commit, changedTasksMutation]);

  const moveTask = useCallback((taskId: string, sectionId: string, beforeTaskId: string | null) => {
    commit(
      (previous) => applyMoveTask(previous, taskId, sectionId, beforeTaskId, timestampAfterState(previous)),
      (next, previous) => [changedTasksMutation(next, previous)],
    );
  }, [commit, changedTasksMutation]);

  const deleteTask = useCallback((taskId: string) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      let changed = false;
      const tasks = previous.tasks.map((task) => {
        if (task.id !== taskId || task.deleted) return task;
        changed = true;
        return { ...task, deleted: true as const, updatedAt: now };
      });
      return changed ? { ...previous, tasks } : previous;
    }, (next, previous) => [changedTasksMutation(next, previous)]);
  }, [commit, changedTasksMutation]);

  // Undo for deleteTask / clearCompleted: un-tombstones with a fresh stamp so
  // the restore wins the last-write-wins merge on every device.
  const restoreTasks = useCallback((taskIds: string[]) => {
    if (!taskIds.length) return;
    commit(
      (previous) => applyRestoreTasks(previous, taskIds, timestampAfterState(previous)),
      (next, previous) => [changedTasksMutation(next, previous)],
    );
  }, [commit, changedTasksMutation]);

  const updateSettings = useCallback((patch: Partial<Pick<SlateSettings, 'theme' | 'hideCompleted'>>) => {
    commit((previous) => {
      const settings: SlateSettings = { ...previous.settings, ...patch, updatedAt: timestampAfterState(previous) };
      return { ...previous, settings };
    }, (next) => [{ type: 'settings' as const, settings: next.settings }]);
  }, [commit]);

  const replaceState = useCallback((incoming: SlateState) => {
    commit((previous) => {
      const now = timestampAfterState(previous);
      const keepIds = new Set([
        ...incoming.sections.map((section) => section.id),
        ...incoming.tasks.map((task) => task.id),
      ]);
      // Everything not present in the imported state becomes a tombstone so the
      // replacement propagates as deletions to every synced device.
      const tombstoneSections = previous.sections
        .filter((section) => !keepIds.has(section.id))
        .map((section) => ({ ...section, deleted: true as const, updatedAt: now }));
      const tombstoneTasks = previous.tasks
        .filter((task) => !keepIds.has(task.id))
        .map((task) => ({ ...task, deleted: true as const, updatedAt: now }));

      const stamp = { updatedAt: now };
      return {
        version: 1 as const,
        settings: { ...incoming.settings, ...stamp },
        sections: [...incoming.sections.map((section) => ({ ...section, ...stamp })), ...tombstoneSections],
        tasks: [...incoming.tasks.map((task) => ({ ...task, ...stamp })), ...tombstoneTasks],
      };
    }, (next) => [{ type: 'replace' as const, state: next }]);
  }, [commit]);

  const replaceWithLists = useCallback((incoming: ImportedList[]) => {
    let created = 0;
    commit((previous) => {
      const usable = incoming
        .map((list) => ({
          title: list.title.trim(),
          color: list.color,
          kind: list.kind,
          tasks: list.tasks.filter((task) => task.title.trim()),
        }))
        .filter((list) => list.title && list.tasks.length);
      if (!usable.length) return previous;

      const now = timestampAfterState(previous);
      const base = createInitialState(now);
      const sections: Section[] = [...base.sections];
      const tasks: Task[] = [];
      let sectionOrder = sections[0]?.order ?? 0;

      for (const list of usable) {
        sectionOrder += ORDER_GAP;
        const section: Section = {
          id: makeId('section'),
          title: list.title.slice(0, 200),
          color: list.color && isHexColor(list.color) ? list.color : DEFAULT_COLOR,
          order: sectionOrder,
          collapsed: false,
          ...(list.kind && isSectionKind(list.kind) ? { kind: list.kind } : {}),
          createdAt: now,
          updatedAt: now,
        };
        sections.push(section);

        let taskOrder = 0;
        for (const item of list.tasks) {
          taskOrder += ORDER_GAP;
          const points = parsePoints(item.points);
          tasks.push({
            id: makeId('task'),
            sectionId: section.id,
            title: item.title.trim().slice(0, 400),
            notes: item.notes ?? '',
            done: item.done,
            ...(item.done ? { completedAt: now } : {}),
            ...(item.priority && isPriority(item.priority) ? { priority: item.priority } : {}),
            ...(item.daypart && isDaypart(item.daypart) ? { daypart: item.daypart } : {}),
            ...(item.startMin !== undefined && isValidStartMin(item.startMin) ? { startMin: item.startMin } : {}),
            ...(item.durationMin !== undefined && isValidDurationMin(item.durationMin) ? { durationMin: item.durationMin } : {}),
            ...(item.color && isHexColor(item.color) ? { color: item.color } : {}),
            ...(points !== undefined ? { points } : {}),
            order: taskOrder,
            createdAt: now,
            updatedAt: now,
          });
          created += 1;
        }
      }

      const keepSectionIds = new Set(sections.map((section) => section.id));
      const tombstoneSections = previous.sections
        .filter((section) => !keepSectionIds.has(section.id))
        .map((section) => ({ ...section, deleted: true as const, updatedAt: now }));
      const tombstoneTasks = previous.tasks
        .map((task) => ({ ...task, deleted: true as const, updatedAt: now }));

      return {
        version: 1 as const,
        settings: { ...previous.settings },
        sections: [...sections, ...tombstoneSections],
        tasks: [...tasks, ...tombstoneTasks],
      };
    }, (next) => [{ type: 'replace' as const, state: next }]);
    return created;
  }, [commit]);

  const resetState = useCallback(() => {
    replaceState(createInitialState());
  }, [replaceState]);

  const applySyncedState = useCallback((next: SlateState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const subscribeMutations = useCallback((listener: SlateMutationListener) => {
    mutationListenersRef.current.add(listener);
    return () => {
      mutationListenersRef.current.delete(listener);
    };
  }, []);

  const clearLocalData = useCallback(async () => {
    persistenceSuspendedRef.current = true;
    window.clearTimeout(saveTimerRef.current);
    await Promise.allSettled([...pendingLocalWritesRef.current]);
    try {
      localStorage.removeItem(LOCAL_KEY);
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith(RECOVERY_PREFIX)) localStorage.removeItem(key);
      }
    } catch {
      // localStorage may be blocked entirely; IndexedDB clear still runs.
    }
    clearMomentumStorage();
    await clearIndexedDbStore();
    persistenceSuspendedRef.current = false;
  }, []);

  return useMemo(() => ({
    state,
    storageMode,
    storageWarning,
    addSection,
    renameSection,
    setSectionColor,
    setSectionKind,
    toggleSectionCollapsed,
    moveSection,
    deleteSection,
    restoreSection,
    clearCompleted,
    resetChecklist,
    addTask,
    addTaskToNewSection,
    importLists,
    replaceWithLists,
    updateTask,
    toggleTask,
    setTasksDone,
    countPomodoro,
    moveTask,
    deleteTask,
    restoreTasks,
    updateSettings,
    replaceState,
    resetState,
    applySyncedState,
    subscribeMutations,
    clearLocalData,
  }), [
    state,
    storageMode,
    storageWarning,
    addSection,
    renameSection,
    setSectionColor,
    setSectionKind,
    toggleSectionCollapsed,
    moveSection,
    deleteSection,
    restoreSection,
    clearCompleted,
    resetChecklist,
    addTask,
    addTaskToNewSection,
    importLists,
    replaceWithLists,
    updateTask,
    toggleTask,
    setTasksDone,
    countPomodoro,
    moveTask,
    deleteTask,
    restoreTasks,
    updateSettings,
    replaceState,
    resetState,
    applySyncedState,
    subscribeMutations,
    clearLocalData,
  ]);
}
