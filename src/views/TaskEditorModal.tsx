import { Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  DAYPART_LABELS,
  DAYPART_ORDER,
  PRIORITY_LABELS,
  PRIORITY_ORDER,
  type Daypart,
  type Section,
  type Task,
  type TaskPriority,
} from '../model';
import type { SlateStore } from '../store';
import { inferSuggestedMinutes } from '../timebox';
import { Modal } from '../ui';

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
  const [priority, setPriority] = useState<TaskPriority | ''>(task.priority ?? '');
  const [pointsText, setPointsText] = useState(task.points !== undefined ? String(task.points) : '');

  const suggestedMinutes = inferSuggestedMinutes({ title, durationMin: task.durationMin });

  function handleSave() {
    const parsedPoints = pointsText.trim() ? Number.parseInt(pointsText.trim(), 10) : undefined;
    onUpdate(task.id, {
      title: title.trim() || task.title,
      notes,
      sectionId,
      daypart: daypart || undefined,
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
            placeholder="Optional context or reminder"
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
