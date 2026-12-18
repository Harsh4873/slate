// Bulk import: turn a pasted markdown outline into lists of tasks.
//
// The shape this targets is a plain daily-todo dump — a heading, then checklist
// items under it, repeated. Two header levels are common in real notes (a group
// label like CLASSES, then a specific one like CSCE 671), but Slate's model has
// only lists and tasks. So a heading that never gets an item of its own is
// treated as a grouping label and dropped, rather than importing as an empty
// list. That is what keeps CLASSES from becoming clutter while CSCE 671 and
// CSCE 627 each become a list.

import {
  isDaypart,
  isPriority,
  isSectionKind,
  type Daypart,
  type SectionKind,
  type TaskPriority,
} from './model';
import { extractInlineTime, isValidDurationMin, isValidStartMin } from './timebox';

const MAX_LIST_TITLE = 200; // matches the list title input's maxLength
const MAX_TASK_TITLE = 400; // matches the task text input's maxLength
const MAX_NOTES = 2000;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** `- [ ] text`, `* [x] text`, `1. [ ] text` */
const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s*(.*)$/;
/** `- text`, `* text`, `+ text` */
const BULLET = /^\s*[-*+]\s+(.*)$/;
/** `1. text`, `2) text` */
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
/** `---`, `***`, `___` */
const HORIZONTAL_RULE = /^\s*([-*_])\s*(?:\1\s*){2,}$/;

export interface ImportedTask {
  title: string;
  done: boolean;
  notes?: string;
  priority?: TaskPriority;
  daypart?: Daypart;
  startMin?: number;
  durationMin?: number;
  color?: string;
  points?: number;
}

export interface ImportedList {
  title: string;
  color?: string;
  kind?: SectionKind;
  tasks: ImportedTask[];
}

export interface ImportPreview {
  lists: ImportedList[];
  taskCount: number;
  /** Headings that carried no items of their own, so were read as group labels. */
  droppedHeadings: string[];
  format?: 'markdown' | 'json';
}

function cleanHeading(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, '') // markdown heading markers
    .replace(/\*\*/g, '') // bold
    .replace(/^[*_\s]+/, '')
    .replace(/[*_\s]+$/, '')
    .replace(/[:：]$/, '') // trailing colon, common in hand-written headers
    .trim()
    .slice(0, MAX_LIST_TITLE);
}

const HEADING_KIND_TAG = /\s*[\[(](routine|timebox|timeline)[\])]\s*$/i;
const DAYPART_HEADING = /^(morning|afternoon|evening)$/i;

function parseHeadingTag(rawHeading: string): { title: string; kind?: SectionKind } {
  const match = rawHeading.match(HEADING_KIND_TAG);
  if (!match) return { title: rawHeading };
  const tag = match[1].toLowerCase();
  const kind: SectionKind = tag === 'routine' ? 'routine' : 'timeline';
  return {
    title: rawHeading.slice(0, match.index).trim().slice(0, MAX_LIST_TITLE),
    kind,
  };
}

export function parseMarkdownImport(text: string, fallbackTitle = 'Imported'): ImportPreview {
  const lines = text.split(/\r?\n/);
  const lists: ImportedList[] = [];
  const droppedHeadings: string[] = [];
  const byTitle = new Map<string, ImportedList>();

  let current: ImportedList | null = null;
  let activeDaypart: Daypart | undefined;
  // A heading is held here until an item actually arrives under it, so a
  // heading that only groups other headings never becomes a list.
  let pending: { title: string; kind?: SectionKind } | null = null;

  function openList(title: string, kind?: SectionKind): ImportedList {
    // A repeated heading appends to the list it already opened rather than
    // creating a second list with the same name.
    const existing = byTitle.get(title.toLowerCase());
    if (existing) {
      if (kind && !existing.kind) existing.kind = kind;
      return existing;
    }
    const list: ImportedList = {
      title,
      ...(kind ? { kind } : {}),
      ...(kind === 'routine' ? { color: '#5c8a6a' } : kind === 'timeline' ? { color: '#4e5d94' } : {}),
      tasks: [],
    };
    lists.push(list);
    byTitle.set(title.toLowerCase(), list);
    return list;
  }

  function addTask(rawTitle: string, done: boolean): void {
    const trimmedRaw = rawTitle.trim();
    if (!trimmedRaw) return;
    const extracted = extractInlineTime(trimmedRaw);
    const trimmed = extracted.title.slice(0, MAX_TASK_TITLE);
    if (!trimmed) return;
    if (pending !== null) {
      current = openList(pending.title, pending.kind);
      pending = null;
    }
    if (current === null) {
      // Items before any heading still need somewhere to land.
      current = openList(fallbackTitle);
    }
    const task: ImportedTask = {
      title: trimmed,
      done,
      ...(current.kind === 'routine' && activeDaypart ? { daypart: activeDaypart } : {}),
      ...(extracted.startMin !== undefined ? { startMin: extracted.startMin } : {}),
      ...(extracted.durationMin !== undefined ? { durationMin: extracted.durationMin } : {}),
    };
    current.tasks.push(task);
  }

  for (const raw of lines) {
    if (!raw.trim() || HORIZONTAL_RULE.test(raw)) continue;

    const checkbox = raw.match(CHECKBOX);
    if (checkbox) {
      addTask(checkbox[2], checkbox[1].toLowerCase() === 'x');
      continue;
    }

    const bullet = raw.match(BULLET) ?? raw.match(NUMBERED);
    if (bullet) {
      addTask(bullet[1], false);
      continue;
    }

    // Anything else is a heading.
    const cleaned = cleanHeading(raw);
    if (!cleaned) continue;

    // Inside a tagged `(routine)` section, Morning/Afternoon/Evening headings
    // switch the daypart instead of splitting into separate lists.
    const insideRoutine = current?.kind === 'routine' || pending?.kind === 'routine';
    if (insideRoutine && DAYPART_HEADING.test(cleaned)) {
      if (pending !== null) {
        current = openList(pending.title, pending.kind);
        pending = null;
      }
      activeDaypart = cleaned.toLowerCase() as Daypart;
      continue;
    }

    const parsed = parseHeadingTag(cleaned);
    if (!parsed.title) continue;
    if (pending !== null && pending.title.toLowerCase() !== parsed.title.toLowerCase()) {
      // The previous heading never got an item: a group label.
      droppedHeadings.push(pending.title);
    }
    pending = parsed;
    current = null;
    activeDaypart = undefined;
  }

  if (pending !== null) droppedHeadings.push(pending.title);

  return {
    lists,
    taskCount: lists.reduce((total, list) => total + list.tasks.length, 0),
    droppedHeadings,
  };
}

function parseJsonTask(value: unknown): ImportedTask | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
  const task: ImportedTask = {
    title: raw.title.trim().slice(0, MAX_TASK_TITLE),
    done: raw.done === true,
  };
  if (typeof raw.notes === 'string' && raw.notes.trim()) task.notes = raw.notes.slice(0, MAX_NOTES);
  if (isPriority(raw.priority)) task.priority = raw.priority;
  if (isDaypart(raw.daypart)) task.daypart = raw.daypart;
  if (isValidStartMin(raw.startMin)) task.startMin = raw.startMin;
  if (isValidDurationMin(raw.durationMin)) task.durationMin = raw.durationMin;
  if (typeof raw.color === 'string' && HEX_COLOR.test(raw.color)) task.color = raw.color;
  if (typeof raw.points === 'number' && Number.isInteger(raw.points) && raw.points >= 1 && raw.points <= 500) {
    task.points = raw.points;
  }
  return task;
}

/**
 * Parses a JSON pack for non-destructive merging into Slate. Accepts:
 *   - `{ lists: [{ title, color?, kind?, tasks: [...] }] }`
 *   - `{ sections: [...], tasks: [...] }` (or a full Slate backup envelope)
 */
export function parseImportPack(text: string): ImportPreview | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const lists: ImportedList[] = [];
  const root = parsed as Record<string, unknown>;
  const source = root.state && typeof root.state === 'object'
    ? (root.state as Record<string, unknown>)
    : root;

  if (Array.isArray(source.lists)) {
    for (const entry of source.lists) {
      if (!entry || typeof entry !== 'object') continue;
      const rawList = entry as Record<string, unknown>;
      if (typeof rawList.title !== 'string' || !rawList.title.trim() || !Array.isArray(rawList.tasks)) continue;
      const tasks = rawList.tasks.map(parseJsonTask).filter((item): item is ImportedTask => item !== null);
      if (!tasks.length) continue;
      lists.push({
        title: rawList.title.trim().slice(0, MAX_LIST_TITLE),
        ...(typeof rawList.color === 'string' && HEX_COLOR.test(rawList.color) ? { color: rawList.color } : {}),
        ...(isSectionKind(rawList.kind) ? { kind: rawList.kind } : {}),
        tasks,
      });
    }
  } else if (Array.isArray(source.sections) && Array.isArray(source.tasks)) {
    const byId = new Map<string, ImportedList>();
    for (const entry of source.sections) {
      if (!entry || typeof entry !== 'object') continue;
      const rawSec = entry as Record<string, unknown>;
      if (rawSec.deleted === true) continue;
      if (typeof rawSec.id !== 'string' || typeof rawSec.title !== 'string' || !rawSec.title.trim()) continue;
      const list: ImportedList = {
        title: rawSec.title.trim().slice(0, MAX_LIST_TITLE),
        ...(typeof rawSec.color === 'string' && HEX_COLOR.test(rawSec.color) ? { color: rawSec.color } : {}),
        ...(isSectionKind(rawSec.kind) ? { kind: rawSec.kind } : {}),
        tasks: [],
      };
      byId.set(rawSec.id, list);
      lists.push(list);
    }
    for (const entry of source.tasks) {
      if (!entry || typeof entry !== 'object') continue;
      const rawTask = entry as Record<string, unknown>;
      if (rawTask.deleted === true) continue;
      if (typeof rawTask.sectionId !== 'string') continue;
      const target = byId.get(rawTask.sectionId);
      if (!target) continue;
      const task = parseJsonTask(rawTask);
      if (task) target.tasks.push(task);
    }
  }

  const nonEmpty = lists.filter((list) => list.tasks.length > 0);
  if (!nonEmpty.length) return null;
  return {
    lists: nonEmpty,
    taskCount: nonEmpty.reduce((total, list) => total + list.tasks.length, 0),
    droppedHeadings: [],
    format: 'json',
  };
}

/** Auto-detects JSON schedule packs vs plain markdown outlines. */
export function parseAnyImport(text: string, fallbackTitle = 'Imported'): ImportPreview {
  const pack = parseImportPack(text);
  if (pack) return pack;
  return { ...parseMarkdownImport(text, fallbackTitle), format: 'markdown' };
}
