import { MAIN_FILE_ID } from '@synclab/shared';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOC_KEYS, ensureProjectTree } from './doc-state.js';
import type { YjsPersistence } from './persistence.js';
import { SharedRoom } from './shared-room.js';

/**
 * The room's own rules on its document, without sockets or Postgres: the project-tree migration on
 * load, the per-room file cap and the clean-up of text and drafts without a file (the WebSocket path
 * is covered by sync.itest.ts).
 */
const rooms: SharedRoom[] = [];
afterEach(() => {
  for (const r of rooms.splice(0)) r.destroy();
});

function open(doc: Y.Doc, maxFiles: number) {
  const persistence = {
    enqueue: vi.fn(),
    flush: vi.fn(() => Promise.resolve()),
    compact: vi.fn(() => Promise.resolve()),
  };
  const room = new SharedRoom(
    'room-1',
    doc,
    persistence as unknown as YjsPersistence,
    { maxShapes: 10, maxFiles, compactEveryUpdates: 1000, compactDebounceMs: 60_000 },
    { warn: vi.fn(), error: vi.fn() },
  );
  rooms.push(room);
  return { room, persistence };
}

/** The cap trims in a microtask after the offending transaction. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function legacyDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.getText(DOC_KEYS.code).insert(0, 'print("old room")');
  doc.getMap(DOC_KEYS.meta).set('language', 'python');
  return doc;
}

function projectDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.transact(() => ensureProjectTree(doc));
  return doc;
}

const CLIENT = { client: true };
function addFiles(doc: Y.Doc, ids: string[]): void {
  doc.transact(() => {
    for (const id of ids) {
      doc.getMap(DOC_KEYS.files).set(id, { kind: 'file', name: `${id}.py`, parentId: null });
      doc.getMap(DOC_KEYS.contents).set(id, new Y.Text(id));
    }
  }, CLIENT);
}

describe('SharedRoom project tree', () => {
  it('adds the tree to a room from before projects and persists it like any update', () => {
    const doc = legacyDoc();
    const { persistence } = open(doc, 500);
    expect(doc.getMap(DOC_KEYS.files).toJSON()).toEqual({
      [MAIN_FILE_ID]: { kind: 'file', name: 'main.py', parentId: null },
    });
    expect(doc.getMap(DOC_KEYS.meta).get('project')).toBe(true);
    expect(doc.getText(DOC_KEYS.code).toJSON()).toBe('print("old room")');
    expect(persistence.enqueue).toHaveBeenCalledTimes(1);
  });

  it('leaves a room that already has its tree unchanged, writing nothing', () => {
    const doc = projectDoc();
    const before = Y.encodeStateVector(doc);
    const { persistence } = open(doc, 500);
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(persistence.enqueue).not.toHaveBeenCalled();
  });

  it('does not apply the file cap to its own changes, such as the migration', async () => {
    // A cap of 0 would remove any entry a client added; the server's own main file stays.
    const doc = legacyDoc();
    open(doc, 0);
    await settle();
    expect([...doc.getMap(DOC_KEYS.files).keys()]).toEqual([MAIN_FILE_ID]);
  });
});

describe('SharedRoom file cap', () => {
  it('keeps client changes within the cap', async () => {
    const doc = projectDoc();
    open(doc, 3);
    addFiles(doc, ['f_a', 'f_b']);
    await settle();
    expect(doc.getMap(DOC_KEYS.files).size).toBe(3);
  });

  it('removes the entries a client added beyond the cap with their text, and stops there', async () => {
    const doc = projectDoc();
    const { persistence } = open(doc, 3);
    addFiles(doc, ['f_a', 'f_b', 'f_c', 'f_d']);
    await settle();
    const files = doc.getMap(DOC_KEYS.files);
    expect(files.size).toBe(3);
    expect(files.has(MAIN_FILE_ID)).toBe(true);
    const kept = [...files.keys()].filter((k) => k !== MAIN_FILE_ID).sort();
    expect([...doc.getMap(DOC_KEYS.contents).keys()].sort()).toEqual(kept);
    // The client's update and one trim; the trim (a server change) does not trigger another.
    expect(persistence.enqueue).toHaveBeenCalledTimes(2);
    await settle();
    expect(files.size).toBe(3);
    expect(persistence.enqueue).toHaveBeenCalledTimes(2);
  });

  it('never removes entries that existed before the change that crossed the cap', async () => {
    const doc = projectDoc();
    open(doc, 2);
    addFiles(doc, ['f_a']);
    await settle();
    addFiles(doc, ['f_b']);
    await settle();
    expect([...doc.getMap(DOC_KEYS.files).keys()].sort()).toEqual(['f_a', MAIN_FILE_ID].sort());
  });
});

describe('SharedRoom file text and language drafts', () => {
  it('keeps text and drafts that belong to files in the tree', async () => {
    const doc = projectDoc();
    open(doc, 10);
    addFiles(doc, ['f_a']);
    doc.transact(() => {
      doc.getMap(DOC_KEYS.drafts).set(`${MAIN_FILE_ID}:java`, 'class Main {}');
      doc.getMap(DOC_KEYS.drafts).set('f_a:go', 'package main');
    }, CLIENT);
    await settle();
    expect(doc.getMap(DOC_KEYS.contents).has('f_a')).toBe(true);
    expect([...doc.getMap(DOC_KEYS.drafts).keys()].sort()).toEqual(['f_a:go', 'main:java']);
  });

  it('removes text and drafts added without a file, or for an unknown language', async () => {
    const doc = projectDoc();
    open(doc, 10);
    doc.transact(() => {
      doc.getMap(DOC_KEYS.contents).set('f_ghost', new Y.Text('x'.repeat(1000)));
      doc.getMap(DOC_KEYS.drafts).set('f_ghost:python', 'x');
      doc.getMap(DOC_KEYS.drafts).set(`${MAIN_FILE_ID}:cobol`, 'x');
      doc.getMap(DOC_KEYS.drafts).set(`${MAIN_FILE_ID}:java:extra`, 'x');
    }, CLIENT);
    await settle();
    expect(doc.getMap(DOC_KEYS.contents).size).toBe(0);
    expect(doc.getMap(DOC_KEYS.drafts).size).toBe(0);
  });

  it('drops the drafts of files removed by the file cap', async () => {
    const doc = projectDoc();
    open(doc, 1);
    doc.transact(() => {
      doc.getMap(DOC_KEYS.files).set('f_x', { kind: 'file', name: 'x.py', parentId: null });
      doc.getMap(DOC_KEYS.contents).set('f_x', new Y.Text('x'));
      doc.getMap(DOC_KEYS.drafts).set('f_x:c', 'int main(){}');
    }, CLIENT);
    await settle();
    expect(doc.getMap(DOC_KEYS.files).has('f_x')).toBe(false);
    expect(doc.getMap(DOC_KEYS.drafts).size).toBe(0);
  });
});
