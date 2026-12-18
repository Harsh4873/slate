import { ClipboardPaste, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { parseAnyImport, type ImportedList } from '../import-markdown';
import type { Section } from '../model';
import { Modal } from '../ui';

const PLACEHOLDER = `Paste your schedule or checklist here…`;

export function ImportModal({
  sections,
  onClose,
  onImport,
  onReplaceAll,
  onResetAll,
}: {
  sections: Section[];
  onClose: () => void;
  onImport: (lists: ImportedList[], options?: { skipDuplicates?: boolean }) => number;
  onReplaceAll: (lists: ImportedList[]) => number;
  onResetAll: () => void;
}) {
  const [text, setText] = useState('');
  const preview = useMemo(() => parseAnyImport(text), [text]);

  const liveTitles = useMemo(() => {
    const set = new Set<string>();
    for (const section of sections) {
      if (!section.deleted) set.add(section.title.trim().toLowerCase());
    }
    return set;
  }, [sections]);

  function handleAdd() {
    if (!preview.taskCount) return;
    onImport(preview.lists, { skipDuplicates: preview.format === 'json' });
    onClose();
  }

  function handleReplace() {
    if (!preview.taskCount) return;
    if (!window.confirm(`Clear everything currently in Slate and replace it with these ${preview.taskCount} items?`)) return;
    onReplaceAll(preview.lists);
    onClose();
  }

  function handleReset() {
    if (!window.confirm('Clear all lists and tasks and reset Slate to an empty Inbox?')) return;
    onResetAll();
    onClose();
  }

  return (
    <Modal
      title="Paste schedule or list"
      onClose={onClose}
      footer={
        <div className="modal-actions">
          <button type="button" className="button button-danger" onClick={handleReset}>
            <RotateCcw aria-hidden="true" /> Reset
          </button>
          <span className="modal-actions-spacer" />
          <button
            type="button"
            className="button button-secondary"
            disabled={preview.taskCount === 0}
            onClick={handleAdd}
          >
            Add
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={preview.taskCount === 0}
            onClick={handleReplace}
          >
            {preview.taskCount === 0 ? 'Replace all' : `Replace (${preview.taskCount})`}
          </button>
        </div>
      }
    >
      <div className="import-pane">
        <textarea
          className="import-input"
          value={text}
          placeholder={PLACEHOLDER}
          aria-label="Paste your schedule or checklist"
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
        />

        {text.trim() && preview.taskCount === 0 && (
          <p className="import-empty" role="status">
            Paste one of the blocks with <code>- [ ]</code> items or JSON to continue.
          </p>
        )}

        {preview.taskCount > 0 && (
          <div className="import-preview" role="status">
            <p className="import-summary">
              <ClipboardPaste aria-hidden="true" />
              {preview.lists.length} list{preview.lists.length === 1 ? '' : 's'} · {preview.taskCount} item{preview.taskCount === 1 ? '' : 's'}
            </p>
            <ul className="import-list">
              {preview.lists.map((row) => (
                <li key={row.title}>
                  <span className="import-list-title">{row.title}</span>
                  <span className="import-list-count">
                    {row.tasks.length}
                    {liveTitles.has(row.title.toLowerCase()) ? ' · exists' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
