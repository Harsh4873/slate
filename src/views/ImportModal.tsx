import { ClipboardPaste, FileJson, RotateCcw } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { parseAnyImport, type ImportedList } from '../import-markdown';
import type { Section } from '../model';
import { Modal } from '../ui';

const PLACEHOLDER = `# Daily routine (routine)
## Morning
- [ ] Drink water
- [ ] Meditate for 5 minutes

## Afternoon
- [ ] 45-minute distraction-free work session

# Daily timebox (timebox)
- [ ] 7:00am-7:10am Morning prep
- [ ] 9:00am-10:30am Focus block`;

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
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [fileError, setFileError] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => parseAnyImport(text), [text]);

  const liveTitles = useMemo(() => {
    const set = new Set<string>();
    for (const section of sections) {
      if (!section.deleted) set.add(section.title.trim().toLowerCase());
    }
    return set;
  }, [sections]);

  const rows = preview.lists.map((list) => ({
    ...list,
    exists: !replaceExisting && liveTitles.has(list.title.toLowerCase()),
  }));
  const newCount = rows.filter((row) => !row.exists).length;
  const mergeCount = rows.length - newCount;

  function runImport() {
    if (!preview.taskCount) return;
    if (replaceExisting) {
      const confirmed = window.confirm(
        `Replace all existing lists and tasks with ${preview.taskCount} item${preview.taskCount === 1 ? '' : 's'} from this import?`,
      );
      if (!confirmed) return;
      onReplaceAll(preview.lists);
    } else {
      onImport(preview.lists, { skipDuplicates: preview.format === 'json' });
    }
    onClose();
  }

  function handleReset() {
    const confirmed = window.confirm(
      'Clear all lists and tasks and reset Slate to a fresh empty Inbox? This syncs across your signed-in devices.',
    );
    if (!confirmed) return;
    onResetAll();
    onClose();
  }

  async function handleFilePick(file: File) {
    setFileError(undefined);
    try {
      const content = await file.text();
      setText(content);
    } catch {
      setFileError('Could not read that file. Try pasting its contents instead.');
    }
  }

  return (
    <Modal
      title="Import schedule or lists"
      onClose={onClose}
      footer={
        <div className="modal-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={() => fileRef.current?.click()}
          >
            <FileJson aria-hidden="true" /> Upload file
          </button>
          <button
            type="button"
            className="button button-danger"
            onClick={handleReset}
          >
            <RotateCcw aria-hidden="true" /> Reset all
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json,text/markdown,.md,text/plain,.txt"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void handleFilePick(file);
            }}
          />
          <span className="modal-actions-spacer" />
          <button type="button" className="button button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={preview.taskCount === 0}
            onClick={runImport}
          >
            {preview.taskCount === 0
              ? 'Add to Slate'
              : replaceExisting
                ? `Replace with ${preview.taskCount}`
                : `Add ${preview.taskCount} item${preview.taskCount === 1 ? '' : 's'}`}
          </button>
        </div>
      }
    >
      <div
        className={`import-pane${draggingFile ? ' is-dragging-file' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDraggingFile(true);
        }}
        onDragLeave={() => setDraggingFile(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDraggingFile(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void handleFilePick(file);
        }}
      >
        <label className="field">
          <span className="field-label">Upload, drop, or paste a .json or .md file</span>
          <textarea
            className="import-input"
            value={text}
            placeholder={PLACEHOLDER}
            aria-label="Markdown or JSON to import"
            spellCheck={false}
            onChange={(event) => setText(event.target.value)}
          />
        </label>

        {fileError && <p className="data-error" role="alert">{fileError}</p>}

        <label className="import-replace-toggle">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={(event) => setReplaceExisting(event.target.checked)}
          />
          <span>Clear what’s currently in Slate and replace with this file</span>
        </label>

        <p className="import-hint">
          Supports <code>.json</code> packs and <code>.md</code> outlines with <code>(routine)</code>{' '}
          (<code>Morning</code> / <code>Afternoon</code> / <code>Evening</code> subheadings),{' '}
          <code>(timebox)</code>, and leading times like <code>9:00am-10:30am</code>.
        </p>

        {text.trim() && preview.taskCount === 0 && (
          <p className="import-empty" role="status">
            Nothing recognized yet — upload or paste a valid JSON pack or at least one <code>- [ ]</code> item under a heading.
          </p>
        )}

        {preview.taskCount > 0 && (
          <div className="import-preview" role="status">
            <p className="import-summary">
              <ClipboardPaste aria-hidden="true" />
              {preview.format === 'json' ? 'JSON pack · ' : 'Markdown · '}
              {replaceExisting
                ? `${preview.lists.length} list${preview.lists.length === 1 ? '' : 's'} (replaces current)`
                : (
                  <>
                    {newCount > 0 && `${newCount} new list${newCount === 1 ? '' : 's'}`}
                    {newCount > 0 && mergeCount > 0 && ', '}
                    {mergeCount > 0 && `${mergeCount} existing list${mergeCount === 1 ? '' : 's'} merged`}
                  </>
                )}
              {` · ${preview.taskCount} item${preview.taskCount === 1 ? '' : 's'}`}
            </p>
            <ul className="import-list">
              {rows.map((row) => (
                <li key={row.title}>
                  <span className="import-list-title">
                    {row.title}
                    {row.kind ? ` (${row.kind})` : ''}
                  </span>
                  <span className="import-list-count">
                    {row.tasks.length} item{row.tasks.length === 1 ? '' : 's'}
                    {row.exists ? ' · merges' : ''}
                  </span>
                </li>
              ))}
            </ul>
            {preview.droppedHeadings.length > 0 && (
              <p className="import-dropped">
                Skipped as group labels: {preview.droppedHeadings.join(', ')}
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
