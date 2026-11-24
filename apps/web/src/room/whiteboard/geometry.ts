import type { Shape } from '@synclab/shared';

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Viewport = { x: number; y: number; zoom: number };
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'start' | 'end';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** Where a board opens: the origin just inside the top-left corner, at 100%. */
export const DEFAULT_VIEWPORT: Viewport = { x: -40, y: -40, zoom: 1 };

const REVEAL_MARGIN = 40;
/** Height kept clear for the floating tool palette at the bottom of the board. */
const REVEAL_PALETTE_SPACE = 80;

/**
 * The viewport to open a board at so its drawing is visible. Returns `undefined` while there is
 * nothing to decide (no size yet, or no shapes), `null` when the default view already shows the
 * whole drawing, and otherwise a view with the drawing's top-left corner just inside the
 * viewport, zoomed out (never in) so that as much of it as possible fits.
 */
export function initialViewport(
  shapes: Shape[],
  size: { w: number; h: number },
): Viewport | null | undefined {
  if (size.w <= 0 || size.h <= 0) return undefined;
  const r = unionBounds(shapes);
  if (!r) return undefined;
  const v = DEFAULT_VIEWPORT;
  const visible =
    r.x >= v.x &&
    r.y >= v.y &&
    r.x + r.w <= v.x + size.w &&
    r.y + r.h <= v.y + size.h - REVEAL_PALETTE_SPACE;
  if (visible) return null;
  const fitW = (size.w - 2 * REVEAL_MARGIN) / Math.max(r.w, 1);
  const fitH = (size.h - 2 * REVEAL_MARGIN - REVEAL_PALETTE_SPACE) / Math.max(r.h, 1);
  const zoom = Math.max(0.25, Math.min(1, fitW, fitH));
  return { zoom, x: r.x - REVEAL_MARGIN / zoom, y: r.y - REVEAL_MARGIN / zoom };
}

/** Approximate text box: monospace-ish width estimate is enough for hit tests and selection. */
export function textBox(s: Extract<Shape, { type: 'text' }>): Rect {
  const lines = s.text.split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return { x: s.x, y: s.y, w: longest * s.fontSize * 0.58, h: lines.length * s.fontSize * 1.3 };
}

export function bounds(s: Shape): Rect {
  switch (s.type) {
    case 'rect':
    case 'ellipse':
      return { x: s.x, y: s.y, w: s.w, h: s.h };
    case 'line':
      return {
        x: Math.min(s.x1, s.x2),
        y: Math.min(s.y1, s.y2),
        w: Math.abs(s.x2 - s.x1),
        h: Math.abs(s.y2 - s.y1),
      };
    case 'text':
      return textBox(s);
    case 'path': {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < s.points.length; i += 2) {
        const x = s.points[i] ?? 0;
        const y = s.points[i + 1] ?? 0;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
  }
}

export function unionBounds(shapes: Shape[]): Rect | null {
  if (shapes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of shapes) {
    const b = bounds(s);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const inside = (p: Point, r: Rect, pad = 0) =>
  p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

/** True when `p` (world units) touches the shape. `tol` is the hit tolerance in world units. */
export function hitTest(s: Shape, p: Point, tol: number): boolean {
  const t = tol + s.strokeWidth / 2;
  switch (s.type) {
    case 'rect': {
      if (s.fill !== 'none') return inside(p, s, t);
      if (!inside(p, s, t)) return false;
      return (
        Math.abs(p.x - s.x) <= t ||
        Math.abs(p.x - (s.x + s.w)) <= t ||
        Math.abs(p.y - s.y) <= t ||
        Math.abs(p.y - (s.y + s.h)) <= t
      );
    }
    case 'ellipse': {
      const rx = s.w / 2;
      const ry = s.h / 2;
      if (rx === 0 || ry === 0) return inside(p, s, t);
      const nx = (p.x - (s.x + rx)) / rx;
      const ny = (p.y - (s.y + ry)) / ry;
      const d = Math.sqrt(nx * nx + ny * ny);
      if (s.fill !== 'none') return d <= 1 + t / Math.min(rx, ry);
      return Math.abs(d - 1) * Math.min(rx, ry) <= t;
    }
    case 'line':
      return distToSegment(p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }) <= t;
    case 'text':
      return inside(p, textBox(s), t);
    case 'path':
      for (let i = 0; i + 3 < s.points.length; i += 2) {
        const a = { x: s.points[i] ?? 0, y: s.points[i + 1] ?? 0 };
        const b = { x: s.points[i + 2] ?? 0, y: s.points[i + 3] ?? 0 };
        if (distToSegment(p, a, b) <= t) return true;
      }
      return (
        s.points.length === 2 && Math.hypot(p.x - (s.points[0] ?? 0), p.y - (s.points[1] ?? 0)) <= t
      );
  }
}

/** The topmost shape under `p` (shapes are in paint order, last is on top). */
export function topmostAt(shapes: Shape[], p: Point, tol: number): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (s && hitTest(s, p, tol)) return s;
  }
  return null;
}

export function screenToWorld(p: Point, v: Viewport): Point {
  return { x: p.x / v.zoom + v.x, y: p.y / v.zoom + v.y };
}

export function worldToScreen(p: Point, v: Viewport): Point {
  return { x: (p.x - v.x) * v.zoom, y: (p.y - v.y) * v.zoom };
}

/** Zoom around a screen-space anchor so the point under the cursor stays put. */
export function zoomAt(v: Viewport, anchor: Point, factor: number): Viewport {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
  const world = screenToWorld(anchor, v);
  return { zoom, x: world.x - anchor.x / zoom, y: world.y - anchor.y / zoom };
}

export function translate(s: Shape, dx: number, dy: number): Shape {
  switch (s.type) {
    case 'rect':
    case 'ellipse':
    case 'text':
      return { ...s, x: s.x + dx, y: s.y + dy };
    case 'line':
      return { ...s, x1: s.x1 + dx, y1: s.y1 + dy, x2: s.x2 + dx, y2: s.y2 + dy };
    case 'path':
      return { ...s, points: s.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) };
  }
}

/** Handles shown for a single selected shape. */
export function handlesFor(s: Shape): Handle[] {
  if (s.type === 'line') return ['start', 'end'];
  if (s.type === 'text') return [];
  return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
}

export function handlePosition(s: Shape, h: Handle): Point {
  if (s.type === 'line') return h === 'start' ? { x: s.x1, y: s.y1 } : { x: s.x2, y: s.y2 };
  const b = bounds(s);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : cx;
  const y = h.startsWith('n') ? b.y : h.startsWith('s') ? b.y + b.h : cy;
  return { x, y };
}

/** Resize `original` by dragging handle `h` to world point `p`. Boxes stay normalised (w, h ≥ 0). */
export function resize(original: Shape, h: Handle, p: Point): Shape {
  if (original.type === 'line') {
    return h === 'start' ? { ...original, x1: p.x, y1: p.y } : { ...original, x2: p.x, y2: p.y };
  }
  if (original.type === 'text') return original;
  const b = bounds(original);
  let x1 = b.x;
  let y1 = b.y;
  let x2 = b.x + b.w;
  let y2 = b.y + b.h;
  if (h.includes('w')) x1 = p.x;
  if (h.includes('e')) x2 = p.x;
  if (h.startsWith('n')) y1 = p.y;
  if (h.startsWith('s')) y2 = p.y;
  const next: Rect = {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
  if (original.type === 'path') {
    const sx = b.w === 0 ? 1 : next.w / b.w;
    const sy = b.h === 0 ? 1 : next.h / b.h;
    return {
      ...original,
      points: original.points.map((v, i) =>
        i % 2 === 0 ? next.x + (v - b.x) * sx : next.y + (v - b.y) * sy,
      ),
    };
  }
  return { ...original, ...next };
}

/** Drop near-duplicate points from a freehand stroke (keeps the doc small). */
export function simplifyPoints(points: number[], minDist: number): number[] {
  if (points.length <= 4) return points;
  const out = [points[0] ?? 0, points[1] ?? 0];
  for (let i = 2; i < points.length - 2; i += 2) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    if (Math.hypot(x - (out[out.length - 2] ?? 0), y - (out[out.length - 1] ?? 0)) >= minDist)
      out.push(x, y);
  }
  out.push(points[points.length - 2] ?? 0, points[points.length - 1] ?? 0);
  return out;
}
