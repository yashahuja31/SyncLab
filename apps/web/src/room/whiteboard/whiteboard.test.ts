import type { RectShape, Shape } from '@synclab/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  bounds,
  DEFAULT_VIEWPORT,
  hitTest,
  initialViewport,
  resize,
  screenToWorld,
  simplifyPoints,
  topmostAt,
  translate,
  unionBounds,
  worldToScreen,
  zoomAt,
} from './geometry';
import {
  addShape,
  board,
  createUndoManager,
  deleteShapes,
  putShapes,
  readShapes,
  reorder,
} from './model';
import { boardTheme, exportSvg } from './render';

const base = { stroke: 'ink' as const, strokeWidth: 2, author: 'u1' };
const rect = (id: string, x = 0, y = 0, fill: 'none' | 'blue' = 'none'): RectShape => ({
  ...base,
  id,
  type: 'rect',
  x,
  y,
  w: 100,
  h: 50,
  fill,
});

describe('initial viewport', () => {
  const size = { w: 800, h: 600 };

  it('waits until the canvas has a size and there is something drawn', () => {
    expect(initialViewport([rect('a')], { w: 0, h: 0 })).toBeUndefined();
    expect(initialViewport([], size)).toBeUndefined();
  });

  it('keeps the default view when the drawing is already visible', () => {
    expect(initialViewport([rect('a', 10, 10)], size)).toBeNull();
  });

  it('moves a drawing that starts above the default view into sight at 100%', () => {
    const v = initialViewport([rect('a', 0, -84)], size);
    expect(v).toEqual({ zoom: 1, x: -40, y: -124 });
    expect(v).not.toEqual(DEFAULT_VIEWPORT);
  });

  it('zooms out (never in) to fit a large drawing, down to 25%', () => {
    const wide = { ...rect('w', 0, 0), w: 1440 };
    expect(initialViewport([wide], size)?.zoom).toBe(0.5);
    const huge = { ...rect('h', 0, 0), w: 100_000 };
    expect(initialViewport([huge], size)?.zoom).toBe(0.25);
  });
});

describe('geometry', () => {
  it('computes bounds for every shape type', () => {
    expect(bounds(rect('shp_a'))).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    expect(
      bounds({ ...base, id: 'shp_l', type: 'line', x1: 10, y1: 40, x2: -10, y2: 0, arrow: true }),
    ).toEqual({
      x: -10,
      y: 0,
      w: 20,
      h: 40,
    });
    expect(bounds({ ...base, id: 'shp_p', type: 'path', points: [5, 5, 15, -5, 10, 20] })).toEqual({
      x: 5,
      y: -5,
      w: 10,
      h: 25,
    });
    expect(unionBounds([])).toBeNull();
  });

  it('hits outlined shapes on their edge and filled shapes anywhere inside', () => {
    const outline = rect('shp_o');
    expect(hitTest(outline, { x: 50, y: 25 }, 3)).toBe(false);
    expect(hitTest(outline, { x: 0.5, y: 25 }, 3)).toBe(true);
    expect(hitTest(rect('shp_f', 0, 0, 'blue'), { x: 50, y: 25 }, 3)).toBe(true);
    const line: Shape = {
      ...base,
      id: 'shp_l',
      type: 'line',
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 0,
      arrow: false,
    };
    expect(hitTest(line, { x: 50, y: 2 }, 3)).toBe(true);
    expect(hitTest(line, { x: 50, y: 10 }, 3)).toBe(false);
  });

  it('picks the topmost shape under the pointer', () => {
    const shapes = [rect('shp_back', 0, 0, 'blue'), rect('shp_front', 20, 10, 'blue')];
    expect(topmostAt(shapes, { x: 30, y: 20 }, 2)?.id).toBe('shp_front');
    expect(topmostAt(shapes, { x: 5, y: 5 }, 2)?.id).toBe('shp_back');
    expect(topmostAt(shapes, { x: 500, y: 500 }, 2)).toBeNull();
  });

  it('keeps boxes normalised when resizing past the opposite edge', () => {
    const r = resize(rect('shp_r'), 'se', { x: -20, y: -10 });
    expect(bounds(r)).toEqual({ x: -20, y: -10, w: 20, h: 10 });
    const l = resize(
      { ...base, id: 'shp_l', type: 'line', x1: 0, y1: 0, x2: 5, y2: 5, arrow: false },
      'end',
      {
        x: 9,
        y: 1,
      },
    );
    expect(l).toMatchObject({ x2: 9, y2: 1 });
  });

  it('scales freehand paths with their box', () => {
    const p: Shape = { ...base, id: 'shp_p', type: 'path', points: [0, 0, 10, 10] };
    expect(resize(p, 'se', { x: 20, y: 20 })).toMatchObject({ points: [0, 0, 20, 20] });
  });

  it('translates every shape type', () => {
    expect(translate(rect('shp_t'), 5, -5)).toMatchObject({ x: 5, y: -5 });
    expect(
      translate({ ...base, id: 'shp_p', type: 'path', points: [1, 2, 3, 4] }, 1, 1),
    ).toMatchObject({
      points: [2, 3, 4, 5],
    });
  });

  it('round-trips screen and world coordinates and zooms around the anchor', () => {
    const v = { x: 100, y: 50, zoom: 2 };
    const world = screenToWorld({ x: 40, y: 20 }, v);
    expect(worldToScreen(world, v)).toEqual({ x: 40, y: 20 });
    const zoomed = zoomAt(v, { x: 40, y: 20 }, 2);
    expect(zoomed.zoom).toBe(4);
    expect(screenToWorld({ x: 40, y: 20 }, zoomed)).toEqual(world);
    expect(zoomAt(v, { x: 0, y: 0 }, 1000).zoom).toBe(8);
  });

  it('drops near-duplicate pen points but keeps the ends', () => {
    expect(simplifyPoints([0, 0, 0.1, 0.1, 0.2, 0.2, 10, 10], 1)).toEqual([0, 0, 10, 10]);
  });
});

describe('board model', () => {
  it('adds, updates, reorders and deletes shapes in paint order', () => {
    const b = board(new Y.Doc());
    addShape(b, rect('shp_aaaa'));
    addShape(b, rect('shp_bbbb', 10));
    expect(readShapes(b).map((s) => s.id)).toEqual(['shp_aaaa', 'shp_bbbb']);
    reorder(b, ['shp_aaaa'], 'front');
    expect(readShapes(b).map((s) => s.id)).toEqual(['shp_bbbb', 'shp_aaaa']);
    putShapes(b, [{ ...rect('shp_aaaa'), x: 99 }]);
    expect(readShapes(b).find((s) => s.id === 'shp_aaaa')).toMatchObject({ x: 99 });
    deleteShapes(b, ['shp_bbbb']);
    expect(readShapes(b).map((s) => s.id)).toEqual(['shp_aaaa']);
    expect(b.zorder.toArray()).toEqual(['shp_aaaa']);
  });

  it('ignores invalid and unknown entries written by other clients', () => {
    const doc = new Y.Doc();
    const b = board(doc);
    addShape(b, rect('shp_good'));
    doc.transact(() => {
      b.shapes.set('shp_star', { ...base, id: 'shp_star', type: 'star' });
      b.shapes.set('shp_bad1', { ...base, id: 'shp_bad1', type: 'rect', x: 'oops' });
      b.shapes.set('shp_mism', rect('shp_other'));
    });
    expect(readShapes(b).map((s) => s.id)).toEqual(['shp_good']);
  });

  it('undoes only this user’s changes', () => {
    const doc = new Y.Doc();
    const b = board(doc);
    const undo = createUndoManager(b);
    addShape(b, rect('shp_mine'));
    undo.stopCapturing();
    // A remote edit (no local origin) must survive undo.
    doc.transact(() => {
      b.shapes.set('shp_them', rect('shp_them', 50));
      b.zorder.push(['shp_them']);
    });
    undo.undo();
    expect(readShapes(b).map((s) => s.id)).toEqual(['shp_them']);
    undo.redo();
    expect(
      readShapes(b)
        .map((s) => s.id)
        .sort(),
    ).toEqual(['shp_mine', 'shp_them']);
  });
});

describe('SVG export', () => {
  it('escapes text and draws arrowheads', () => {
    const svg = exportSvg(
      [
        {
          ...base,
          id: 'shp_text',
          type: 'text',
          x: 0,
          y: 0,
          text: '<script>alert(1)</script> & co',
          fontSize: 16,
        },
        { ...base, id: 'shp_arr', type: 'line', x1: 0, y1: 0, x2: 50, y2: 0, arrow: true },
      ],
      boardTheme('light', '#0065CA'),
    );
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; co');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('<polygon');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
  });

  it('uses the theme palette for colors', () => {
    const light = exportSvg([rect('shp_c')], boardTheme('light', '#0065CA'));
    const dark = exportSvg([rect('shp_c')], boardTheme('dark', '#54ACFF'));
    expect(light).toContain('stroke="#1D1D1F"');
    expect(dark).toContain('stroke="#F5F5F7"');
  });
});
