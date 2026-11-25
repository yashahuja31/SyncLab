import {
  LANGUAGE_FILENAMES,
  MAIN_FILE_ID,
  PROJECT_DEPTH_MAX,
  PROJECT_PATH_MAX,
  PROJECT_DOC_KEYS,
  ProjectNodeSchema,
  STARTER_TEMPLATES,
  fileNameError,
  languageForPath,
  withLanguageExtension,
  type FileKind,
  type Language,
  type ProjectFile,
  type ProjectNode,
} from '@synclab/shared';
import { useSyncExternalStore } from 'react';
import * as Y from 'yjs';

/**
 * The room's project files (D38), read from and written to the shared Yjs document. The structure is
 * a map of entries with parent ids, so a rename or a move changes one entry and concurrent edits to
 * different entries merge cleanly.
 */
export type FileEntry = {
  id: string;
  kind: FileKind;
  name: string;
  /** Effective parent: null at the root, also for entries whose parent is missing or would loop. */
  parentId: string | null;
  path: string;
  depth: number;
};

export type TreeNode = FileEntry & { children: TreeNode[] };

export type Project = {
  byId: Map<string, FileEntry>;
  roots: TreeNode[];
  /** Every file, sorted by path. */
  files: FileEntry[];
};

export class ProjectError extends Error {}

const treeOf = (doc: Y.Doc) => doc.getMap<unknown>(PROJECT_DOC_KEYS.tree);
const contentsOf = (doc: Y.Doc) => doc.getMap<unknown>(PROJECT_DOC_KEYS.contents);
const draftsOf = (doc: Y.Doc) => doc.getMap<unknown>(PROJECT_DOC_KEYS.drafts);

const compareEntries = (a: FileEntry, b: FileEntry) =>
  a.kind !== b.kind
    ? a.kind === 'folder'
      ? -1
      : 1
    : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) ||
      a.id.localeCompare(b.id);

/** Parse the tree. Invalid entries are ignored; entries under a missing parent or in a loop move to the root. */
export function readProject(doc: Y.Doc): Project {
  const raw = new Map<string, ProjectNode>();
  for (const [id, value] of treeOf(doc).entries()) {
    const parsed = ProjectNodeSchema.safeParse(value);
    if (parsed.success) raw.set(id, parsed.data);
  }
  const parentOf = (id: string): string | null => {
    const parentId = raw.get(id)?.parentId ?? null;
    if (parentId === null || raw.get(parentId)?.kind !== 'folder') return null;
    // Walk up from the parent; reaching `id` again means a loop (two concurrent moves).
    const seen = new Set<string>([id]);
    for (let p: string | null = parentId; p !== null;) {
      if (seen.has(p)) return null;
      seen.add(p);
      const next: string | null = raw.get(p)?.parentId ?? null;
      p = next !== null && raw.get(next)?.kind === 'folder' ? next : null;
    }
    return parentId;
  };

  const nodes = new Map<string, TreeNode>();
  for (const [id, node] of raw) {
    nodes.set(id, {
      id,
      kind: node.kind,
      name: node.name,
      parentId: parentOf(id),
      path: '',
      depth: 0,
      children: [],
    });
  }
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId === null ? undefined : nodes.get(node.parentId);
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  const byId = new Map<string, FileEntry>();
  const files: FileEntry[] = [];
  const visit = (list: TreeNode[], prefix: string, depth: number) => {
    list.sort(compareEntries);
    for (const node of list) {
      node.path = prefix ? `${prefix}/${node.name}` : node.name;
      node.depth = depth;
      byId.set(node.id, node);
      if (node.kind === 'file') files.push(node);
      visit(node.children, node.path, depth + 1);
    }
  };
  visit(roots, '', 0);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { byId, roots, files };
}

type ProjectStore = { subscribe: (onChange: () => void) => () => void; get: () => Project };
const stores = new WeakMap<Y.Doc, ProjectStore>();

/** One cached snapshot per document, re-read when the tree changes (not on every keystroke). */
function projectStore(doc: Y.Doc): ProjectStore {
  const existing = stores.get(doc);
  if (existing) return existing;
  let snapshot = readProject(doc);
  const listeners = new Set<() => void>();
  treeOf(doc).observe(() => {
    snapshot = readProject(doc);
    for (const listener of listeners) listener();
  });
  const store: ProjectStore = {
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    get: () => snapshot,
  };
  stores.set(doc, store);
  return store;
}

/** The live project tree of a room document. */
export function useProject(doc: Y.Doc): Project {
  const store = projectStore(doc);
  return useSyncExternalStore(store.subscribe, store.get);
}

/** The shared text of a file, or null when it has none. */
export function fileText(doc: Y.Doc, id: string): Y.Text | null {
  if (id === MAIN_FILE_ID) return doc.getText(PROJECT_DOC_KEYS.mainText);
  const text = contentsOf(doc).get(id);
  return text instanceof Y.Text ? text : null;
}

function childrenOf(project: Project, parentId: string | null): FileEntry[] {
  return [...project.byId.values()].filter((e) => e.parentId === parentId);
}

function checkName(project: Project, parentId: string | null, name: string, selfId?: string): void {
  const problem = fileNameError(name);
  if (problem) throw new ProjectError(problem);
  const lower = name.toLowerCase();
  const clash = childrenOf(project, parentId).find(
    (e) => e.id !== selfId && e.name.toLowerCase() === lower,
  );
  if (clash) {
    throw new ProjectError(
      `There is already a ${clash.kind} called ${clash.name} ${parentId === null ? 'at the top level' : 'in this folder'}.`,
    );
  }
}

/**
 * Refuse a name or place that would give the entry, or anything inside it, a path longer than a run
 * can send (PROJECT_PATH_MAX).
 */
function checkPathLength(
  project: Project,
  parentId: string | null,
  name: string,
  selfId?: string,
): void {
  const parent = parentId === null ? undefined : project.byId.get(parentId);
  const prefix = parent ? parent.path.length + 1 : 0;
  const self = selfId === undefined ? undefined : project.byId.get(selfId);
  // Longest path inside this entry, measured from the end of its own path.
  const tail = self
    ? Math.max(
        0,
        ...[...project.byId.values()]
          .filter((e) => e.path.startsWith(`${self.path}/`))
          .map((e) => e.path.length - self.path.length),
      )
    : 0;
  if (prefix + name.length + tail > PROJECT_PATH_MAX) {
    throw new ProjectError(
      `Paths can be at most ${String(PROJECT_PATH_MAX)} characters long. Use a shorter name or fewer folders.`,
    );
  }
}

function folderDepth(project: Project, folderId: string | null): number {
  return folderId === null ? 0 : (project.byId.get(folderId)?.depth ?? 0) + 1;
}

const newId = () => `f_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;

/** Create a file or folder and return its id. Throws ProjectError with a message for the user. */
export function createEntry(
  doc: Y.Doc,
  input: { kind: FileKind; name: string; parentId: string | null; content?: string },
): string {
  const project = readProject(doc);
  if (input.parentId !== null && project.byId.get(input.parentId)?.kind !== 'folder') {
    throw new ProjectError('That folder no longer exists.');
  }
  checkName(project, input.parentId, input.name);
  checkPathLength(project, input.parentId, input.name);
  if (folderDepth(project, input.parentId) > PROJECT_DEPTH_MAX) {
    throw new ProjectError(`Folders can be nested at most ${String(PROJECT_DEPTH_MAX)} deep.`);
  }
  const id = newId();
  doc.transact(() => {
    treeOf(doc).set(id, { kind: input.kind, name: input.name, parentId: input.parentId });
    if (input.kind === 'file') contentsOf(doc).set(id, new Y.Text(input.content ?? ''));
  });
  return id;
}

export function renameEntry(doc: Y.Doc, id: string, name: string): void {
  const project = readProject(doc);
  const entry = project.byId.get(id);
  if (!entry) throw new ProjectError('That file no longer exists.');
  if (entry.name === name) return;
  checkName(project, entry.parentId, name, id);
  checkPathLength(project, entry.parentId, name, id);
  treeOf(doc).set(id, { kind: entry.kind, name, parentId: entry.parentId });
}

/** Move an entry into a folder (or the root, with null). */
export function moveEntry(doc: Y.Doc, id: string, parentId: string | null): void {
  const project = readProject(doc);
  const entry = project.byId.get(id);
  if (!entry) throw new ProjectError('That file no longer exists.');
  if (entry.parentId === parentId) return;
  if (parentId !== null) {
    const target = project.byId.get(parentId);
    if (target?.kind !== 'folder') throw new ProjectError('That folder no longer exists.');
    if (target.id === id || target.path.startsWith(`${entry.path}/`)) {
      throw new ProjectError('A folder cannot be moved into itself.');
    }
  }
  checkName(project, parentId, entry.name, id);
  checkPathLength(project, parentId, entry.name, id);
  const deepest = Math.max(
    ...[...project.byId.values()]
      .filter((e) => e.id === id || e.path.startsWith(`${entry.path}/`))
      .map((e) => e.depth - entry.depth),
  );
  if (folderDepth(project, parentId) + deepest > PROJECT_DEPTH_MAX) {
    throw new ProjectError(`Folders can be nested at most ${String(PROJECT_DEPTH_MAX)} deep.`);
  }
  treeOf(doc).set(id, { kind: entry.kind, name: entry.name, parentId });
}

/** Ids of an entry and everything inside it. */
export function subtreeIds(project: Project, id: string): string[] {
  const entry = project.byId.get(id);
  if (!entry) return [];
  return [...project.byId.values()]
    .filter((e) => e.id === id || e.path.startsWith(`${entry.path}/`))
    .map((e) => e.id);
}

/** Delete an entry, everything inside it and their text. */
export function deleteEntry(doc: Y.Doc, id: string): void {
  const ids = subtreeIds(readProject(doc), id);
  doc.transact(() => {
    for (const each of ids) {
      treeOf(doc).delete(each);
      if (each === MAIN_FILE_ID) {
        const main = doc.getText(PROJECT_DOC_KEYS.mainText);
        main.delete(0, main.length);
      } else {
        contentsOf(doc).delete(each);
      }
      for (const key of [...draftsOf(doc).keys()]) {
        if (key.startsWith(`${each}:`)) draftsOf(doc).delete(key);
      }
    }
  });
}

/**
 * Switch a file to another language, the way a single-file coding site does (D39): the file's
 * current code is kept in the room under its old language, and the file gets the code it last had
 * in the new language, or that language's starter template. The file is renamed to match
 * (`main.py` -> `Main.java`; other names keep their stem). Everyone in the room sees the switch, and
 * anyone can switch back to get the earlier code.
 */
export function switchLanguage(doc: Y.Doc, id: string, next: Language): void {
  const project = readProject(doc);
  const entry = project.byId.get(id);
  const text = fileText(doc, id);
  if (entry?.kind !== 'file' || !text) throw new ProjectError('That file no longer exists.');
  const current = languageForPath(entry.name);
  if (current === next) return;
  const name =
    current && entry.name === LANGUAGE_FILENAMES[current]
      ? LANGUAGE_FILENAMES[next]
      : withLanguageExtension(entry.name, next);
  checkName(project, entry.parentId, name, id);
  checkPathLength(project, entry.parentId, name, id);
  const drafts = draftsOf(doc);
  doc.transact(() => {
    if (current) drafts.set(`${id}:${current}`, text.toJSON());
    const saved = drafts.get(`${id}:${next}`);
    text.delete(0, text.length);
    text.insert(0, typeof saved === 'string' ? saved : STARTER_TEMPLATES[next]);
    treeOf(doc).set(id, { kind: entry.kind, name, parentId: entry.parentId });
    if (id === MAIN_FILE_ID) doc.getMap(PROJECT_DOC_KEYS.meta).set('language', next);
  });
}

/** Every file with its current text, for a run or a download. */
export function snapshotFiles(doc: Y.Doc, project: Project): ProjectFile[] {
  return project.files.map((f) => ({ path: f.path, content: fileText(doc, f.id)?.toJSON() ?? '' }));
}

/**
 * Find or create the folders of `path` (`a/b` in `a/b/c.py`) under `parentId` and return the id of
 * the innermost one. Used by uploads.
 */
export function ensureFolders(
  doc: Y.Doc,
  parentId: string | null,
  folders: string[],
): string | null {
  let current = parentId;
  for (const name of folders) {
    const existing = childrenOf(readProject(doc), current).find(
      (e) => e.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing && existing.kind !== 'folder') {
      throw new ProjectError(`${existing.path} is a file, so it cannot hold other files.`);
    }
    current = existing
      ? existing.id
      : createEntry(doc, { kind: 'folder', name, parentId: current });
  }
  return current;
}
