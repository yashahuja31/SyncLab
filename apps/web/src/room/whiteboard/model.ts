import { parseShape, type Shape } from '@synclab/shared';
import * as Y from 'yjs';

/**
 * Whiteboard document operations. Every write happens in one transaction tagged with LOCAL_ORIGIN,
 * so the per-user UndoManager tracks exactly this user's changes.
 */
export const LOCAL_ORIGIN = Symbol('synclab-board-local');

export type Board = { shapes: Y.Map<unknown>; zorder: Y.Array<string>; doc: Y.Doc };

export function board(doc: Y.Doc): Board {
  return { doc, shapes: doc.getMap<unknown>('shapes'), zorder: doc.getArray<string>('zorder') };
}

/** Valid shapes in paint order (back to front). Shapes missing from zorder are drawn last. */
export function readShapes(b: Board): Shape[] {
  const seen = new Set<string>();
  const out: Shape[] = [];
  const take = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const s = parseShape(b.shapes.get(id));
    if (s && s.id === id) out.push(s);
  };
  for (const id of b.zorder.toArray()) take(id);
  for (const id of b.shapes.keys()) take(id);
  return out;
}

export function createUndoManager(b: Board): Y.UndoManager {
  return new Y.UndoManager([b.shapes, b.zorder], {
    trackedOrigins: new Set([LOCAL_ORIGIN]),
    captureTimeout: 400,
  });
}

const tx = (b: Board, fn: () => void) => {
  b.doc.transact(fn, LOCAL_ORIGIN);
};

export function addShape(b: Board, shape: Shape): void {
  tx(b, () => {
    b.shapes.set(shape.id, shape);
    b.zorder.push([shape.id]);
  });
}

/** Replace shapes with updated versions (moves, resizes, style changes). Unknown ids are skipped. */
export function putShapes(b: Board, shapes: Shape[]): void {
  if (shapes.length === 0) return;
  tx(b, () => {
    for (const s of shapes) if (b.shapes.has(s.id)) b.shapes.set(s.id, s);
  });
}

export function deleteShapes(b: Board, ids: string[]): void {
  if (ids.length === 0) return;
  const drop = new Set(ids);
  tx(b, () => {
    for (const id of ids) b.shapes.delete(id);
    const order = b.zorder.toArray();
    for (let i = order.length - 1; i >= 0; i--) if (drop.has(order[i] ?? '')) b.zorder.delete(i, 1);
  });
}

/** Move ids to the front (top) or back (bottom) of the paint order, keeping their relative order. */
export function reorder(b: Board, ids: string[], where: 'front' | 'back'): void {
  const move = new Set(ids);
  const order = b.zorder.toArray();
  const kept = order.filter((id) => !move.has(id));
  const moved = order.filter((id) => move.has(id));
  const next = where === 'front' ? [...kept, ...moved] : [...moved, ...kept];
  if (next.every((id, i) => id === order[i])) return;
  tx(b, () => {
    b.zorder.delete(0, b.zorder.length);
    b.zorder.push(next);
  });
}
