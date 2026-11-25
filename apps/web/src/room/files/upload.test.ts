import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { fileText, readProject } from './project';
import { importFiles, MAX_UPLOAD_FILE_BYTES, uploadPath, type UploadSource } from './upload';

const source = (path: string, text: string, size = text.length): UploadSource => ({
  path,
  size,
  text: () => Promise.resolve(text),
});

function roomDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('monaco').insert(0, 'old');
  doc.getMap('files').set('main', { kind: 'file', name: 'main.py', parentId: null });
  return doc;
}

describe('importFiles', () => {
  it('adds files, creates their folders and replaces files with the same path', async () => {
    const doc = roomDoc();
    const result = await importFiles(doc, null, [
      source('proj/src/util.py', 'def f(): pass'),
      source('proj/src/data.txt', 'a b'),
      source('main.py', 'new'),
    ]);
    expect(result).toEqual({ added: 2, replaced: 1, skipped: [] });
    const project = readProject(doc);
    expect(project.files.map((f) => f.path)).toEqual([
      'main.py',
      'proj/src/data.txt',
      'proj/src/util.py',
    ]);
    expect(fileText(doc, 'main')?.toJSON()).toBe('new');
  });

  it('skips bad names, large files, binary files and generated folders', async () => {
    const doc = roomDoc();
    const result = await importFiles(doc, null, [
      source('.env', 'SECRET=1'),
      source('big.py', 'x', MAX_UPLOAD_FILE_BYTES + 1),
      source('image.py', 'PNG\u0000\u0001'),
      source('app/node_modules/x/index.js', 'module.exports = 1'),
      source('ok.py', 'print(1)'),
    ]);
    expect(result.added).toBe(1);
    expect(result.skipped).toEqual([
      '.env (name not allowed)',
      'big.py (larger than 128 KB)',
      'image.py (not a text file)',
    ]);
  });

  it('uploads into a chosen folder and never over a folder', async () => {
    const doc = roomDoc();
    await importFiles(doc, null, [source('lib/a.py', '1')]);
    const lib = readProject(doc).files.find((f) => f.path === 'lib/a.py')?.parentId ?? null;
    const result = await importFiles(doc, lib, [source('b.py', '2'), source('a.py/c.py', '3')]);
    expect(result.added).toBe(1);
    expect(result.skipped[0]).toContain('a.py/c.py');
    expect(readProject(doc).files.map((f) => f.path)).toContain('lib/b.py');
    const folderClash = await importFiles(doc, null, [source('lib', 'x')]);
    expect(folderClash.skipped).toEqual(['lib (a folder has that name)']);
  });

  it('keeps the folder structure of folder uploads', () => {
    const file = new File(['x'], 'a.py');
    expect(uploadPath(file)).toBe('a.py');
    Object.defineProperty(file, 'webkitRelativePath', { value: 'proj/a.py' });
    expect(uploadPath(file)).toBe('proj/a.py');
  });
});
