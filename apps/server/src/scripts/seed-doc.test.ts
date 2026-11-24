import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DOC_KEYS } from '../modules/sync/doc-state.js';
import { createSeedDocState, DEMO_CODE } from './seed-doc.js';

describe('createSeedDocState', () => {
  it.each([
    ['binarySearch', 'python'],
    ['bfs', 'cpp'],
    ['twoSum', 'javascript'],
    ['routes', 'python'],
  ] as const)('encodes %s as the shared code with language %s', (key, language) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, createSeedDocState(DEMO_CODE[key], language));
    expect(doc.getText(DOC_KEYS.code).toJSON()).toBe(DEMO_CODE[key]);
    expect(doc.getMap(DOC_KEYS.meta).get('language')).toBe(language);
    expect(doc.getMap(DOC_KEYS.shapes).size).toBe(0);
    doc.destroy();
  });

  it('has non-empty sample programs', () => {
    for (const [key, code] of Object.entries(DEMO_CODE)) {
      expect(code.trim().length, key).toBeGreaterThan(50);
    }
  });
});
