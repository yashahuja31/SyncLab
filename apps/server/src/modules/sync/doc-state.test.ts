import { MAIN_FILE_ID } from '@synclab/shared';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { createInitialDocState, DOC_KEYS, ensureProjectTree } from './doc-state.js';

describe('project tree', () => {
  it('gives new rooms a main file in the room language, holding the starter code', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, createInitialDocState('javascript'));
    expect(doc.getMap(DOC_KEYS.files).toJSON()).toEqual({
      [MAIN_FILE_ID]: { kind: 'file', name: 'main.js', parentId: null },
    });
    expect(doc.getMap(DOC_KEYS.meta).get('project')).toBe(true);
    expect(doc.getText(DOC_KEYS.code).toJSON()).toContain('console.log');
  });

  it('turns a room made before projects into a one-file project and keeps its code', () => {
    const doc = new Y.Doc();
    doc.getText(DOC_KEYS.code).insert(0, 'int main() {}');
    doc.getMap(DOC_KEYS.meta).set('language', 'cpp');
    expect(ensureProjectTree(doc)).toBe(true);
    expect(doc.getMap(DOC_KEYS.files).get(MAIN_FILE_ID)).toEqual({
      kind: 'file',
      name: 'main.cpp',
      parentId: null,
    });
    expect(doc.getText(DOC_KEYS.code).toJSON()).toBe('int main() {}');
    expect(ensureProjectTree(doc)).toBe(false);
  });

  it('does not bring the main file back once every file has been deleted', () => {
    const doc = new Y.Doc();
    ensureProjectTree(doc);
    doc.getMap(DOC_KEYS.files).delete(MAIN_FILE_ID);
    expect(ensureProjectTree(doc)).toBe(false);
    expect(doc.getMap(DOC_KEYS.files).size).toBe(0);
  });

  it('keeps an existing tree and only marks it, falling back to Python for unknown languages', () => {
    const tree = new Y.Doc();
    tree.getMap(DOC_KEYS.files).set('f_1', { kind: 'folder', name: 'src', parentId: null });
    ensureProjectTree(tree);
    expect([...tree.getMap(DOC_KEYS.files).keys()]).toEqual(['f_1']);

    const odd = new Y.Doc();
    odd.getMap(DOC_KEYS.meta).set('language', 'cobol');
    ensureProjectTree(odd);
    expect(odd.getMap(DOC_KEYS.files).get(MAIN_FILE_ID)).toMatchObject({ name: 'main.py' });
  });
});
