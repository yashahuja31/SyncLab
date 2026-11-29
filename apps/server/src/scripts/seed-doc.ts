import type { Language, Shape } from '@synclab/shared';
import * as Y from 'yjs';
import { DOC_KEYS, ensureProjectTree } from '../modules/sync/doc-state.js';

/** Sample programs for the seeded demo rooms. Each one compiles and runs as written. */
export const DEMO_CODE = {
  binarySearch: `def binary_search(items: list[int], target: int) -> int:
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
`,
  bfs: `#include <iostream>
#include <queue>
#include <vector>

// Breadth-first search: shortest number of edges from node 0 to every other node.
int main() {
    const int n = 6;
    std::vector<std::vector<int>> adj = {{1, 2}, {0, 3}, {0, 3, 4}, {1, 2, 5}, {2, 5}, {3, 4}};
    std::vector<int> dist(n, -1);
    std::queue<int> q;
    dist[0] = 0;
    q.push(0);
    while (!q.empty()) {
        int u = q.front();
        q.pop();
        for (int v : adj[u]) {
            if (dist[v] == -1) {
                dist[v] = dist[u] + 1;
                q.push(v);
            }
        }
    }
    for (int i = 0; i < n; ++i) std::cout << "node " << i << ": " << dist[i] << "\\n";
    return 0;
}
`,
  twoSum: `// Two Sum: indices of the two numbers that add up to the target, in one pass.
function twoSum(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need), i];
    seen.set(nums[i], i);
  }
  return null;
}

console.log(twoSum([2, 7, 11, 15], 9));
console.log(twoSum([3, 2, 4], 6));
`,
  routes: `import heapq

# Dijkstra over a small city map; weights are minutes between stops.
GRAPH = {
    "Depot": {"Market": 4, "Station": 2},
    "Station": {"Market": 1, "Library": 7},
    "Market": {"Library": 3, "Harbour": 8},
    "Library": {"Harbour": 2},
    "Harbour": {},
}


def shortest(start: str) -> dict[str, int]:
    dist = {start: 0}
    heap = [(0, start)]
    while heap:
        d, node = heapq.heappop(heap)
        if d > dist.get(node, float("inf")):
            continue
        for nxt, w in GRAPH[node].items():
            if d + w < dist.get(nxt, float("inf")):
                dist[nxt] = d + w
                heapq.heappush(heap, (d + w, nxt))
    return dist


for stop, minutes in sorted(shortest("Depot").items(), key=lambda kv: kv[1]):
    print(f"{stop:<8} {minutes:>3} min")
`,
} as const;

/**
 * Whiteboard sketch for the binary search room: the sorted array as boxes with indices, and the
 * lo / mid / hi pointers for the first step of `binary_search(data, 7)`.
 */
export function binarySearchSketch(author: string): Shape[] {
  const values = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29];
  const cell = 56;
  const shapes: Shape[] = [
    {
      id: 'shp_seedtitle',
      type: 'text',
      x: 0,
      y: -84,
      text: 'search(7): first step',
      fontSize: 20,
      stroke: 'ink',
      strokeWidth: 1,
      author,
    },
  ];
  values.forEach((v, i) => {
    const highlight = i === 4;
    shapes.push({
      id: `shp_seedcell${String(i)}`,
      type: 'rect',
      x: i * cell,
      y: 0,
      w: cell,
      h: cell,
      fill: highlight ? 'blue' : 'none',
      stroke: highlight ? 'blue' : 'ink',
      strokeWidth: 2,
      author,
    });
    shapes.push({
      id: `shp_seedval${String(i)}`,
      type: 'text',
      x: i * cell + (v < 10 ? 22 : 16),
      y: 17,
      text: String(v),
      fontSize: 18,
      stroke: 'ink',
      strokeWidth: 1,
      author,
    });
    shapes.push({
      id: `shp_seedidx${String(i)}`,
      type: 'text',
      x: i * cell + 24,
      y: -24,
      text: String(i),
      fontSize: 12,
      stroke: 'gray',
      strokeWidth: 1,
      author,
    });
  });
  const pointer = (
    id: string,
    i: number,
    label: string,
    color: 'green' | 'blue' | 'orange',
  ): Shape[] => [
    {
      id: `shp_seedarr${id}`,
      type: 'line',
      x1: i * cell + 28,
      y1: 120,
      x2: i * cell + 28,
      y2: 66,
      arrow: true,
      stroke: color,
      strokeWidth: 2,
      author,
    },
    {
      id: `shp_seedlbl${id}`,
      type: 'text',
      x: i * cell + 14,
      y: 126,
      text: label,
      fontSize: 16,
      stroke: color,
      strokeWidth: 1,
      author,
    },
  ];
  shapes.push(
    ...pointer('lo', 0, 'lo', 'green'),
    ...pointer('mid', 4, 'mid', 'blue'),
    ...pointer('hi', 9, 'hi', 'orange'),
  );
  return shapes;
}

/** Encoded document state holding `code` and the shared language. */
export function createSeedDocState(
  code: string,
  language: Language,
  shapes: Shape[] = [],
  files: Record<string, string> = {},
): Uint8Array<ArrayBuffer> {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText(DOC_KEYS.code).insert(0, code);
    doc.getMap(DOC_KEYS.meta).set('language', language);
    for (const s of shapes) doc.getMap(DOC_KEYS.shapes).set(s.id, s);
    doc.getArray<string>(DOC_KEYS.zorder).push(shapes.map((s) => s.id));
    ensureProjectTree(doc);
    for (const [name, content] of Object.entries(files)) {
      const id = 'f_' + String(doc.getMap(DOC_KEYS.files).size);
      doc.getMap(DOC_KEYS.files).set(id, { kind: 'file', name, parentId: null });
      doc.getMap(DOC_KEYS.contents).set(id, new Y.Text(content));
    }
  });
  const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}
