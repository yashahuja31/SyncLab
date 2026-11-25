import {
  LANGUAGE_FILENAMES,
  LANGUAGES,
  MAIN_FILE_ID,
  PROJECT_DOC_KEYS,
  STARTER_TEMPLATES,
  type Language,
  type ProjectNode,
} from '@synclab/shared';
import * as Y from 'yjs';

/** Names of the shared types in every room document. */
export const DOC_KEYS = {
  code: PROJECT_DOC_KEYS.mainText,
  files: PROJECT_DOC_KEYS.tree,
  contents: PROJECT_DOC_KEYS.contents,
  drafts: PROJECT_DOC_KEYS.drafts,
  shapes: 'shapes',
  zorder: 'zorder',
  meta: PROJECT_DOC_KEYS.meta,
} as const;

function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/**
 * Give a document its project tree if it has never had one: a single `main.<ext>` file whose text
 * is the existing `monaco` Y.Text (D38). Returns true when it changed the document. Call inside a
 * transaction.
 */
export function ensureProjectTree(doc: Y.Doc): boolean {
  const meta = doc.getMap<unknown>(DOC_KEYS.meta);
  const tree = doc.getMap<ProjectNode>(DOC_KEYS.files);
  if (meta.get(PROJECT_DOC_KEYS.initialised) === true) return false;
  if (tree.size === 0) {
    const language = meta.get('language');
    const name = LANGUAGE_FILENAMES[isLanguage(language) ? language : 'python'];
    tree.set(MAIN_FILE_ID, { kind: 'file', name, parentId: null });
  }
  meta.set(PROJECT_DOC_KEYS.initialised, true);
  return true;
}

/** Encoded initial state for a new room: the language's starter template as the project's main file. */
export function createInitialDocState(language: Language): Uint8Array<ArrayBuffer> {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText(DOC_KEYS.code).insert(0, STARTER_TEMPLATES[language]);
    doc.getMap(DOC_KEYS.meta).set('language', language);
    ensureProjectTree(doc);
  });
  const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}
