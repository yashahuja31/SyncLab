import * as Y from 'yjs';
import { DOC_KEYS } from '../modules/sync/doc-state.js';

const DEMO_CODE = `def binary_search(items: list[int], target: int) -> int:
    """Return the index of target in a sorted list, or -1 if it is absent."""
    lo, hi = 0, len(items) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if items[mid] == target:
            return mid
        if items[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1


if __name__ == "__main__":
    data = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29]
    for t in (7, 4, 29):
        print(f"search({t}) -> {binary_search(data, t)}")
`;

/** Encoded state for the seeded demo room: sample code plus the shared language. */
export function createSeedDocState(): Uint8Array<ArrayBuffer> {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText(DOC_KEYS.code).insert(0, DEMO_CODE);
    doc.getMap(DOC_KEYS.meta).set('language', 'python');
  });
  const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}
