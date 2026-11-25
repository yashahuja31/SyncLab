import { LANGUAGE_FILENAMES, LANGUAGES, STARTER_TEMPLATES } from '@synclab/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  createEntry,
  deleteEntry,
  fileText,
  ProjectError,
  readProject,
  switchLanguage,
} from './project';

/** A one-file room as the server creates it. */
function roomDoc(code = STARTER_TEMPLATES.python): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('monaco').insert(0, code);
  doc.getMap('meta').set('language', 'python');
  doc.getMap('files').set('main', { kind: 'file', name: 'main.py', parentId: null });
  return doc;
}

const mainName = (doc: Y.Doc) => readProject(doc).byId.get('main')?.name;
const mainCode = (doc: Y.Doc) => fileText(doc, 'main')?.toJSON();

describe('switchLanguage', () => {
  it('loads the starter template of a language the file has not used, and renames the file', () => {
    const doc = roomDoc('print("my python")');
    switchLanguage(doc, 'main', 'java');
    expect(mainName(doc)).toBe('Main.java');
    expect(mainCode(doc)).toBe(STARTER_TEMPLATES.java);
    expect(doc.getMap('meta').get('language')).toBe('java');
  });

  it('keeps the code written in each language and brings it back when switching back', () => {
    const doc = roomDoc('print("my python")');
    switchLanguage(doc, 'main', 'cpp');
    const text = fileText(doc, 'main');
    text?.insert(0, '// my c++\n');
    switchLanguage(doc, 'main', 'python');
    expect(mainName(doc)).toBe('main.py');
    expect(mainCode(doc)).toBe('print("my python")');
    switchLanguage(doc, 'main', 'cpp');
    expect(mainCode(doc)).toBe(`// my c++\n${STARTER_TEMPLATES.cpp}`);
  });

  it('keeps the drafts in the room, so another member switching back gets the same code', () => {
    const alice = roomDoc('print("shared python")');
    const bob = new Y.Doc();
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
    switchLanguage(alice, 'main', 'go');
    Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
    expect(fileText(bob, 'main')?.toJSON()).toBe(STARTER_TEMPLATES.go);
    switchLanguage(bob, 'main', 'python');
    expect(fileText(bob, 'main')?.toJSON()).toBe('print("shared python")');
  });

  it('works for every language and gives each its default file name', () => {
    const doc = roomDoc();
    for (const language of LANGUAGES) {
      switchLanguage(doc, 'main', language);
      expect(mainName(doc)).toBe(LANGUAGE_FILENAMES[language]);
      expect(mainCode(doc)).toBe(STARTER_TEMPLATES[language]);
    }
  });

  it('keeps a custom file name stem and does nothing when the language is unchanged', () => {
    const doc = roomDoc();
    const id = createEntry(doc, { kind: 'file', name: 'solve.py', parentId: null, content: 'x' });
    switchLanguage(doc, id, 'python');
    expect(fileText(doc, id)?.toJSON()).toBe('x');
    switchLanguage(doc, id, 'rust');
    expect(readProject(doc).byId.get(id)?.name).toBe('solve.rs');
    expect(doc.getMap('meta').get('language')).toBe('python'); // only the main file sets it
  });

  it('refuses a switch whose file name is taken, without changing the code', () => {
    const doc = roomDoc('print(1)');
    createEntry(doc, { kind: 'file', name: 'Main.java', parentId: null });
    expect(() => {
      switchLanguage(doc, 'main', 'java');
    }).toThrow(ProjectError);
    expect(mainCode(doc)).toBe('print(1)');
    expect(() => {
      switchLanguage(doc, 'missing', 'java');
    }).toThrow('That file no longer exists.');
  });

  it('forgets a file’s drafts when the file is deleted', () => {
    const doc = roomDoc();
    switchLanguage(doc, 'main', 'c');
    expect(doc.getMap('drafts').size).toBe(1);
    deleteEntry(doc, 'main');
    expect(doc.getMap('drafts').size).toBe(0);
  });
});
