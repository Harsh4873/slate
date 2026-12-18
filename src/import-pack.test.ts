import { describe, expect, it } from 'vitest';
import { parseAnyImport, parseImportPack } from './import-markdown';
import { createInitialState } from './model';
import { parseSlateState } from './store';

describe('parseImportPack', () => {
  it('parses a list pack preserving kind, daypart, timebox, and color fields', () => {
    const payload = JSON.stringify({
      lists: [
        {
          title: 'Morning Focus',
          kind: 'routine',
          color: '#5c8a6a',
          tasks: [
            { title: 'Stretch', daypart: 'morning', done: false },
            { title: 'Deep session', startMin: 540, durationMin: 60, color: '#4e5d94', points: 25, done: false },
          ],
        },
      ],
    });
    const parsed = parseImportPack(payload);
    expect(parsed?.format).toBe('json');
    expect(parsed?.lists).toHaveLength(1);
    expect(parsed?.lists[0].kind).toBe('routine');
    expect(parsed?.lists[0].tasks[0].daypart).toBe('morning');
    expect(parsed?.lists[0].tasks[1]).toMatchObject({
      title: 'Deep session',
      startMin: 540,
      durationMin: 60,
      color: '#4e5d94',
      points: 25,
    });
  });

  it('parses a full Slate state backup envelope non-destructively', () => {
    const state = {
      ...createInitialState('2026-07-12T10:00:00.000Z'),
      sections: [
        {
          id: 's1',
          title: 'Schedule',
          color: '#4e5d94',
          kind: 'timeline',
          order: 1000,
          collapsed: false,
          createdAt: '2026-07-12T10:00:00.000Z',
          updatedAt: '2026-07-12T10:00:00.000Z',
        },
      ],
      tasks: [
        {
          id: 't1',
          sectionId: 's1',
          title: 'Plan day',
          notes: '',
          done: false,
          startMin: 450,
          durationMin: 30,
          order: 1000,
          createdAt: '2026-07-12T10:00:00.000Z',
          updatedAt: '2026-07-12T10:00:00.000Z',
        },
      ],
    };
    const envelope = { storageFormat: 'slate-v1', savedAt: '2026-07-12T10:00:00.000Z', state };
    const result = parseAnyImport(JSON.stringify(envelope));
    expect(result.format).toBe('json');
    expect(result.taskCount).toBe(1);
    expect(result.lists[0].kind).toBe('timeline');

    const roundTripped = parseSlateState(state);
    expect(roundTripped.sections[0].kind).toBe('timeline');
    expect(roundTripped.tasks[0].startMin).toBe(450);
    expect(roundTripped.tasks[0].durationMin).toBe(30);
  });

  it('rejects invalid JSON or drops invalid metadata cleanly', () => {
    expect(parseImportPack('{not json')).toBeNull();
    const cleaned = parseImportPack(JSON.stringify({
      lists: [{
        title: 'Test',
        kind: 'invalid-kind',
        tasks: [{ title: 'Item', startMin: 9999, durationMin: 1, points: 0, daypart: 'midnight' }],
      }],
    }));
    expect(cleaned?.lists[0].kind).toBeUndefined();
    expect(cleaned?.lists[0].tasks[0]).toEqual({ title: 'Item', done: false });
  });

  it('parses tagged markdown routines with dayparts and timebox lists with inline times', () => {
    const md = [
      '# Recovery routine (routine)',
      '## Morning',
      '- [ ] Drink water',
      '## Afternoon',
      '- [ ] 45-minute focus session',
      '## Evening',
      '- [ ] No screens before sleep',
      '',
      '# Schedule (timebox)',
      '- [ ] 7:00am-7:10am Morning prep',
      '- [ ] 9:00am-11:30am Deep block',
    ].join('\n');
    const result = parseAnyImport(md);
    expect(result.format).toBe('markdown');
    expect(result.lists).toHaveLength(2);
    expect(result.lists[0].title).toBe('Recovery routine');
    expect(result.lists[0].kind).toBe('routine');
    expect(result.lists[0].tasks.map((task) => task.daypart)).toEqual(['morning', 'afternoon', 'evening']);
    expect(result.lists[1].title).toBe('Schedule');
    expect(result.lists[1].kind).toBe('timeline');
    expect(result.lists[1].tasks[0]).toMatchObject({ title: 'Morning prep', startMin: 420, durationMin: 10 });
    expect(result.lists[1].tasks[1]).toMatchObject({ title: 'Deep block', startMin: 540, durationMin: 150 });
  });
});
