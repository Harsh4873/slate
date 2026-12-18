import { Clock, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  DAYPART_LABELS,
  DAYPART_ORDER,
  PRIORITY_LABELS,
  PRIORITY_ORDER,
  SLATE_COLORS,
  SLATE_COLOR_NAMES,
  type Daypart,
  type Section,
  type Task,
  type TaskPriority,
} from '../model';
import type { SlateStore } from '../store';
import {
  DEFAULT_TIMEBOX_DURATION_MIN,
  formatTimeInput,
  inferSuggestedMinutes,
  nowMinutesOfDay,
  parseTimeInput,
} from '../timebox';
import { Modal } from '../ui';

const DURATION_PRESETS = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120] as const;

export function TaskEditorModal({
  task,
  sections,
  onUpdate,
  onDelete,
  onStartFocus,
  onClose,
}: {
  task: Task;
  sections: Section[];
  onUpdate: SlateStore['updateTask'];
  onDelete: () => void;
  onStartFocus: (minutes: number) => void;
  onClose: () => void;
}) {
  const liveSections = sections.filter((section) => !section.deleted);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [sectionId, setSectionId] = useState(task.sectionId);
  const [daypart, setDaypart] = useState<Daypart | ''>(task.daypart ?? '');
  const [startTimeText, setStartTimeText] = useState(
    task.startMin !== undefined ? formatTimeInput(task.startMin) : '',
  );
  const [durationMin, setDurationMin] = useState<number>(
    task.durationMin ?? DEFAULT_TIMEBOX_DURATION_MIN,
  );
  const [color, setColor] = useState<string>(task.color ?? '');
  const [priority, setPriority] = useState<TaskPriority | ''>(task.priority ?? '');
  const [pointsText, setPointsText] = useState(task.points !== undefined ? String(task.points) : '');

  const suggestedMinutes = inferSuggestedMinutes({
    title,
    durationMin: startTimeText ? durationMin : undefined,
  });

  function nudgeStart(deltaMin: number) {
    const base = parseTimeInput(startTimeText) ?? Math.round(nowMinutesOfDay() / 5) * 5;
    const next = ((base + deltaMin) % 1440 + 1440) % 1440;
    setStartTimeText(formatTimeInput(next));
  }

  function setStartNow() {
    const rounded = Math.round(nowMinutesOfDay() / 5) * 5 % 1440;
    setStartTimeText(formatTimeInput(rounded));
  }

  function handleSave() {
    const parsedStart = startTimeText.trim() ? parseTimeInput(startTimeText) : undefined;
    const parsedPoints = pointsText.trim() ? Number.parseInt(pointsText.trim(), 10) : undefined;
    onUpdate(task.id, {
      title: title.trim() || task.title,
      notes,
      sectionId,
      daypart: daypart || undefined,
      startMin: parsedStart,
      durationMin: parsedStart !== undefined ? durationMin : undefined,
      color: color || undefined,
      priority: priority || undefined,
      points: parsedPoints && Number.isInteger(parsedPoints) && parsedPoints >= 1 && parsedPoints <= 500
        ? parsedPoints
        : undefined,
    });
    onClose();
  }

  return (
    <Modal
      title="Edit task"
      onClose={onClose}
      footer={
        <div className="modal-actions">
          <button
            type="button"
            className="button button-danger"
            onClick={() => {
              onDelete();
              onClose();
            }}
          >
            <Trash2 aria-hidden="true" /> Delete
          </button>
          <span className="modal-actions-spacer" />
          <button type="button" className="button button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button button-primary" onClick={handleSave}>
            Save
          </button>
        </div>
      }
    >
      <form
        className="editor-form"
        onSubmit={(event) => {
          event.preventDefault();
          handleSave();
        }}
      >
        <label className="field">
          <span className="field-label">Title</span>
          <input
            className="field-input"
            value={title}
            maxLength={400}
            placeholder="Task title"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div className="editor-row">
          <label className="field">
            <span className="field-label">List</span>
            <select
              className="field-input"
              value={sectionId}
              onChange={(event) => setSectionId(event.target.value)}
            >
              {liveSections.map((section) => (
                <option key={section.id} value={section.id}>{section.title || 'Untitled list'}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Daypart</span>
            <select
              className="field-input"
              value={daypart}
              onChange={(event) => setDaypart(event.target.value as Daypart | '')}
            >
              <option value="">None</option>
              {DAYPART_ORDER.map((item) => (
                <option key={item} value={item}>{DAYPART_LABELS[item]}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="editor-card">
          <div className="editor-card-head">
            <span className="field-label">
              <Clock aria-hidden="true" /> Timebox schedule
            </span>
            {startTimeText && (
              <button
                type="button"
                className="text-link-button"
                onClick={() => setStartTimeText('')}
              >
                Clear time
              </button>
            )}
          </div>

          <div className="time-controls">
            <input
              type="time"
              className="field-input"
              aria-label="Start time"
              value={startTimeText}
              onChange={(event) => setStartTimeText(event.target.value)}
            />
            <button type="button" className="chip-button" onClick={setStartNow}>Now</button>
            <button type="button" className="chip-button" onClick={() => nudgeStart(-15)}>-15m</button>
            <button type="button" className="chip-button" onClick={() => nudgeStart(15)}>+15m</button>
          </div>

          <div className="preset-grid" role="group" aria-label="Duration presets">
            {DURATION_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`chip-button${durationMin === preset ? ' is-selected' : ''}`}
                onClick={() => {
                  setDurationMin(preset);
                  if (!startTimeText) setStartNow();
                }}
              >
                {preset >= 60 ? `${preset / 60}h` : `${preset}m`}
              </button>
            ))}
          </div>
        </div>

        <div className="editor-row">
          <div className="field">
            <span className="field-label">Color</span>
            <div className="swatch-row">
              <button
                type="button"
                className={`swatch-clear${color === '' ? ' is-selected' : ''}`}
                aria-label="Use list color"
                aria-pressed={color === ''}
                onClick={() => setColor('')}
              >
                Auto
              </button>
              {SLATE_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className="list-color-swatch"
                  style={{ color: swatch }}
                  aria-label={SLATE_COLOR_NAMES[swatch] ?? swatch}
                  aria-pressed={color === swatch}
                  onClick={() => setColor(swatch)}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="editor-row">
          <label className="field">
            <span className="field-label">Priority</span>
            <select
              className="field-input"
              value={priority}
              onChange={(event) => setPriority(event.target.value as TaskPriority | '')}
            >
              <option value="">Default</option>
              {PRIORITY_ORDER.map((item) => (
                <option key={item} value={item}>{PRIORITY_LABELS[item]}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span className="field-label">Custom XP</span>
            <input
              type="number"
              min={1}
              max={500}
              className="field-input"
              value={pointsText}
              placeholder="Auto (10–30)"
              onChange={(event) => setPointsText(event.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Notes</span>
          <textarea
            className="field-input field-textarea"
            rows={3}
            value={notes}
            maxLength={2000}
            placeholder="Optional context, rules, or reminder"
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>

        <button
          type="button"
          className="button button-secondary editor-focus-btn"
          onClick={() => {
            onStartFocus(suggestedMinutes);
            onClose();
          }}
        >
          <Play aria-hidden="true" /> Start {suggestedMinutes}m focus session
        </button>
      </form>
    </Modal>
  );
}
