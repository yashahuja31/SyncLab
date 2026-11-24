import { STARTER_TEMPLATES, type Language } from '@synclab/shared';
import * as Y from 'yjs';

/** Names of the shared types in every room document. */
export const DOC_KEYS = {
  code: 'monaco',
  shapes: 'shapes',
  zorder: 'zorder',
  meta: 'meta',
} as const;

/** Encoded initial state for a new room: the language's starter template and the shared language. */
export function createInitialDocState(language: Language): Uint8Array<ArrayBuffer> {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText(DOC_KEYS.code).insert(0, STARTER_TEMPLATES[language]);
    doc.getMap(DOC_KEYS.meta).set('language', language);
  });
  const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}
