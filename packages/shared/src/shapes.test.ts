import { describe, expect, it } from 'vitest';
import { MAX_PATH_POINTS, newShapeId, parseShape, SHAPE_ID_PATTERN } from './shapes.js';

const common = { id: 'shp_abcd1234', stroke: 'ink', strokeWidth: 2, author: 'u1' };

describe('shape schema', () => {
  it('accepts every shape type', () => {
    expect(
      parseShape({ ...common, type: 'rect', x: 0, y: 0, w: 10, h: 5, fill: 'none' }),
    ).not.toBeNull();
    expect(
      parseShape({ ...common, type: 'ellipse', x: 1, y: 1, w: 3, h: 3, fill: 'blue' }),
    ).not.toBeNull();
    expect(parseShape({ ...common, type: 'line', x1: 0, y1: 0, x2: 5, y2: 5 })).toMatchObject({
      arrow: false,
    });
    expect(
      parseShape({ ...common, type: 'text', x: 0, y: 0, text: 'BFS', fontSize: 16 }),
    ).not.toBeNull();
    expect(parseShape({ ...common, type: 'path', points: [0, 0, 1, 1] })).not.toBeNull();
  });

  it('ignores unknown types and malformed entries', () => {
    for (const bad of [
      null,
      'shape',
      { ...common, type: 'star' },
      { ...common, type: 'rect', x: 0, y: 0, w: -1, h: 5, fill: 'none' },
      { ...common, type: 'rect', x: Number.NaN, y: 0, w: 1, h: 5, fill: 'none' },
      { ...common, id: 'bad id', type: 'line', x1: 0, y1: 0, x2: 1, y2: 1 },
      { ...common, stroke: '#ff0000', type: 'line', x1: 0, y1: 0, x2: 1, y2: 1 },
      { ...common, type: 'path', points: [0, 0, 1] },
      { ...common, type: 'path', points: new Array<number>(MAX_PATH_POINTS * 2 + 2).fill(0) },
      { ...common, type: 'text', x: 0, y: 0, text: 'x'.repeat(2001), fontSize: 16 },
    ]) {
      expect(parseShape(bad)).toBeNull();
    }
  });

  it('generates valid unique ids', () => {
    const ids = new Set(Array.from({ length: 200 }, () => newShapeId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(SHAPE_ID_PATTERN.test(id)).toBe(true);
  });
});
