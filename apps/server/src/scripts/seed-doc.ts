import type { Language } from '@synclab/shared';
import * as Y from 'yjs';
import { DOC_KEYS } from '../modules/sync/doc-state.js';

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

/** Encoded document state holding `code` and the shared language. */
export function createSeedDocState(code: string, language: Language): Uint8Array<ArrayBuffer> {
  const doc = new Y.Doc();
  doc.transact(() => {
    doc.getText(DOC_KEYS.code).insert(0, code);
    doc.getMap(DOC_KEYS.meta).set('language', language);
  });
  const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return state;
}
