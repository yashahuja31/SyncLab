import { renderHook, act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FILE_NAME_MAX, isProjectPath } from '@synclab/shared';
import * as Y from 'yjs';
import { monacoLanguageFor } from './languages';
import {
  createEntry,
  deleteEntry,
  ensureFolders,
  fileText,
  moveEntry,
  ProjectError,
  readProject,
  renameEntry,
  snapshotFiles,
  useProject,
} from './project';

/** A room document as the server creates it: one main.py in the shared `monaco` text. */
function roomDoc(code = 'print(1)'): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('monaco').insert(0, code);
  doc.getMap('files').set('main', { kind: 'file', name: 'main.py', parentId: null });
  return doc;
}

const paths = (doc: Y.Doc) => [...readProject(doc).byId.values()].map((e) => e.path);

describe('reading the project tree', () => {
  it('builds paths, puts folders first and sorts names naturally', () => {
    const doc = roomDoc();
    const src = createEntry(doc, { kind: 'folder', name: 'src', parentId: null });
    createEntry(doc, { kind: 'file', name: 'b10.py', parentId: src });
    createEntry(doc, { kind: 'file', name: 'b2.py', parentId: src });
    createEntry(doc, { kind: 'file', name: 'a.py', parentId: null });
    expect(paths(doc)).toEqual(['src', 'src/b2.py', 'src/b10.py', 'a.py', 'main.py']);
    const project = readProject(doc);
    expect(project.files.map((f) => f.path)).toEqual([
      'a.py',
      'main.py',
      'src/b10.py',
      'src/b2.py',
    ]);
    expect(project.byId.get(src)?.depth).toBe(0);
  });

  it('ignores invalid entries and moves orphans and loops to the top level', () => {
    const doc = roomDoc();
    const tree = doc.getMap('files');
    tree.set('bad1', { kind: 'file', name: '../escape', parentId: null });
    tree.set('bad2', 'not an object');
    tree.set('orphan', { kind: 'file', name: 'lost.py', parentId: 'missing' });
    tree.set('a', { kind: 'folder', name: 'a', parentId: 'b' });
    tree.set('b', { kind: 'folder', name: 'b', parentId: 'a' });
    tree.set('in-file', { kind: 'file', name: 'x.py', parentId: 'main' });
    expect(paths(doc).sort()).toEqual(['a', 'b', 'lost.py', 'main.py', 'x.py']);
  });

  it('gives the main file the shared monaco text and other files their own', () => {
    const doc = roomDoc('print("main")');
    const id = createEntry(doc, { kind: 'file', name: 'u.py', parentId: null, content: 'x = 1' });
    expect(fileText(doc, 'main')?.toJSON()).toBe('print("main")');
    expect(fileText(doc, id)?.toJSON()).toBe('x = 1');
    expect(fileText(doc, 'nope')).toBeNull();
    expect(snapshotFiles(doc, readProject(doc))).toEqual([
      { path: 'main.py', content: 'print("main")' },
      { path: 'u.py', content: 'x = 1' },
    ]);
  });
});

describe('changing the tree', () => {
  it('refuses bad names and names already used in the same folder, ignoring case', () => {
    const doc = roomDoc();
    expect(() => createEntry(doc, { kind: 'file', name: 'a b.py', parentId: null })).toThrow(
      ProjectError,
    );
    expect(() => createEntry(doc, { kind: 'file', name: 'MAIN.PY', parentId: null })).toThrow(
      /already a file called main.py at the top level/,
    );
    const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
    expect(() => createEntry(doc, { kind: 'file', name: 'main.py', parentId: lib })).not.toThrow();
    expect(() => createEntry(doc, { kind: 'file', name: 'x.py', parentId: 'main' })).toThrow(
      'That folder no longer exists.',
    );
  });

  it('limits how deep folders can be nested', () => {
    const doc = roomDoc();
    let parent: string | null = null;
    for (let i = 0; i <= 8; i++)
      parent = createEntry(doc, { kind: 'folder', name: `d${String(i)}`, parentId: parent });
    expect(() => createEntry(doc, { kind: 'file', name: 'deep.py', parentId: parent })).toThrow(
      /nested at most 8 deep/,
    );
  });

  it('refuses entries whose path would be longer than a run can send', () => {
    // The API refuses run paths over PROJECT_PATH_MAX, so the tree must not create them either.
    const doc = roomDoc();
    const a = createEntry(doc, { kind: 'folder', name: 'a'.repeat(FILE_NAME_MAX), parentId: null });
    const b = createEntry(doc, { kind: 'folder', name: 'b'.repeat(FILE_NAME_MAX), parentId: a });
    const name = `${'c'.repeat(FILE_NAME_MAX - 3)}.py`;
    expect(isProjectPath(`${'a'.repeat(FILE_NAME_MAX)}/${'b'.repeat(FILE_NAME_MAX)}/${name}`)).toBe(
      false,
    );
    expect(() => createEntry(doc, { kind: 'file', name, parentId: b })).toThrow(ProjectError);
    expect(readProject(doc).files.every((f) => isProjectPath(f.path))).toBe(true);
  });

  it('renames and moves entries, never into themselves', () => {
    const doc = roomDoc();
    const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
    const inner = createEntry(doc, { kind: 'folder', name: 'inner', parentId: lib });
    renameEntry(doc, 'main', 'app.py');
    moveEntry(doc, 'main', inner);
    expect(paths(doc)).toContain('lib/inner/app.py');
    expect(() => {
      moveEntry(doc, lib, inner);
    }).toThrow('A folder cannot be moved into itself.');
    expect(() => {
      moveEntry(doc, lib, lib);
    }).toThrow('A folder cannot be moved into itself.');
    createEntry(doc, { kind: 'file', name: 'app.py', parentId: null });
    expect(() => {
      moveEntry(doc, 'main', null);
    }).toThrow(/already a file called app.py/);
    expect(() => {
      renameEntry(doc, 'gone', 'x.py');
    }).toThrow('That file no longer exists.');
  });

  it('deletes a folder with everything in it, and empties the main file text', () => {
    const doc = roomDoc('print(1)');
    const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
    const util = createEntry(doc, { kind: 'file', name: 'u.py', parentId: lib, content: 'x' });
    moveEntry(doc, 'main', lib);
    deleteEntry(doc, lib);
    expect(doc.getMap('files').size).toBe(0);
    expect(doc.getMap('contents').has(util)).toBe(false);
    expect(doc.getText('monaco').toJSON()).toBe('');
  });

  it('finds or creates nested folders, refusing to go through a file', () => {
    const doc = roomDoc();
    const first = ensureFolders(doc, null, ['src', 'lib']);
    expect(ensureFolders(doc, null, ['SRC', 'lib'])).toBe(first);
    expect(paths(doc)).toContain('src/lib');
    expect(() => ensureFolders(doc, null, ['main.py'])).toThrow(/is a file/);
  });
});

describe('useProject', () => {
  it('updates when someone else changes the tree, not when file text changes', () => {
    const doc = roomDoc();
    const { result } = renderHook(() => useProject(doc));
    const before = result.current;
    act(() => {
      doc.getText('monaco').insert(0, '# typing ');
    });
    expect(result.current).toBe(before);
    act(() => {
      doc.getMap('files').set('f_new', { kind: 'file', name: 'new.py', parentId: null });
    });
    expect(result.current.files.map((f) => f.path)).toEqual(['main.py', 'new.py']);
  });
});

describe('monacoLanguageFor', () => {
  it('highlights by extension and falls back to plain text', () => {
    expect(monacoLanguageFor('src/a.py')).toBe('python');
    expect(monacoLanguageFor('geo.hpp')).toBe('cpp');
    expect(monacoLanguageFor('notes.md')).toBe('markdown');
    expect(monacoLanguageFor('LICENSE')).toBe('plaintext');
  });
});
