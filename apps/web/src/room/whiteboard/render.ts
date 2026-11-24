import type { BoardColor, Shape } from '@synclab/shared';
import { withAlpha } from '../../design/color';
import { boardFillAlpha, boardPalette, fonts, themes, type ThemeName } from '../../design/tokens';
import { bounds, handlePosition, handlesFor, type Rect, type Viewport } from './geometry';

export type BoardTheme = {
  name: ThemeName;
  canvas: string;
  dot: string;
  selection: string;
  handleFill: string;
  colors: Record<BoardColor, string>;
  fillAlpha: number;
};

export function boardTheme(name: ThemeName, accentText: string): BoardTheme {
  const t = themes[name];
  return {
    name,
    canvas: t.canvas,
    dot: t['border-strong'],
    selection: accentText,
    handleFill: t.surface,
    colors: boardPalette[name],
    fillAlpha: boardFillAlpha[name],
  };
}

export type RemoteCursor = { name: string; color: string; x: number; y: number };

export type Scene = {
  shapes: Shape[];
  viewport: Viewport;
  theme: BoardTheme;
  selection: Set<string>;
  /** Shape being drawn right now (not yet in the document). */
  draft: Shape | null;
  cursors: RemoteCursor[];
  /** Screen-space marquee rectangle while box-selecting. */
  marquee: Rect | null;
};

const fillOf = (s: { fill: BoardColor | 'none' }, t: BoardTheme) =>
  s.fill === 'none' ? null : withAlpha(t.colors[s.fill], t.fillAlpha);

function arrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = Math.max(8, w * 4);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 7), y2 - size * Math.sin(angle - Math.PI / 7));
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 7), y2 - size * Math.sin(angle + Math.PI / 7));
  ctx.closePath();
  ctx.fill();
}

/** Draws one shape in world coordinates (the context is already transformed). */
export function drawShape(ctx: CanvasRenderingContext2D, s: Shape, t: BoardTheme): void {
  const stroke = t.colors[s.stroke];
  ctx.strokeStyle = stroke;
  ctx.fillStyle = stroke;
  ctx.lineWidth = s.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (s.type) {
    case 'rect': {
      const f = fillOf(s, t);
      ctx.beginPath();
      ctx.roundRect(s.x, s.y, s.w, s.h, Math.min(4, s.w / 2, s.h / 2));
      if (f) {
        ctx.fillStyle = f;
        ctx.fill();
      }
      ctx.stroke();
      return;
    }
    case 'ellipse': {
      const f = fillOf(s, t);
      ctx.beginPath();
      ctx.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
      if (f) {
        ctx.fillStyle = f;
        ctx.fill();
      }
      ctx.stroke();
      return;
    }
    case 'line':
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      if (s.arrow) arrowHead(ctx, s.x1, s.y1, s.x2, s.y2, s.strokeWidth);
      return;
    case 'text': {
      ctx.font = `500 ${String(s.fontSize)}px ${fonts.sans}`;
      ctx.textBaseline = 'top';
      s.text.split('\n').forEach((line, i) => {
        ctx.fillText(line, s.x, s.y + i * s.fontSize * 1.3);
      });
      return;
    }
    case 'path': {
      const p = s.points;
      ctx.beginPath();
      ctx.moveTo(p[0] ?? 0, p[1] ?? 0);
      if (p.length === 2) {
        ctx.lineTo((p[0] ?? 0) + 0.01, p[1] ?? 0);
      } else {
        // Smooth the stroke with quadratic curves through segment midpoints.
        for (let i = 2; i < p.length - 2; i += 2) {
          const mx = ((p[i] ?? 0) + (p[i + 2] ?? 0)) / 2;
          const my = ((p[i + 1] ?? 0) + (p[i + 3] ?? 0)) / 2;
          ctx.quadraticCurveTo(p[i] ?? 0, p[i + 1] ?? 0, mx, my);
        }
        ctx.lineTo(p[p.length - 2] ?? 0, p[p.length - 1] ?? 0);
      }
      ctx.stroke();
    }
  }
}

function drawDots(
  ctx: CanvasRenderingContext2D,
  v: Viewport,
  width: number,
  height: number,
  t: BoardTheme,
): void {
  let step = 24;
  while (step * v.zoom < 12) step *= 2;
  const radius = Math.max(0.6, Math.min(1.2, v.zoom));
  ctx.fillStyle = t.dot;
  const startX = Math.floor(v.x / step) * step;
  const startY = Math.floor(v.y / step) * step;
  for (let x = startX; x < v.x + width / v.zoom; x += step) {
    for (let y = startY; y < v.y + height / v.zoom; y += step) {
      ctx.beginPath();
      ctx.arc((x - v.x) * v.zoom, (y - v.y) * v.zoom, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawSelection(ctx: CanvasRenderingContext2D, shapes: Shape[], scene: Scene): void {
  const { viewport: v, theme: t } = scene;
  const selected = shapes.filter((s) => scene.selection.has(s.id));
  ctx.strokeStyle = t.selection;
  ctx.lineWidth = 1;
  for (const s of selected) {
    const b = bounds(s);
    const pad = 4 / v.zoom;
    ctx.setLineDash([]);
    ctx.strokeRect(
      (b.x - v.x - pad) * v.zoom,
      (b.y - v.y - pad) * v.zoom,
      (b.w + pad * 2) * v.zoom,
      (b.h + pad * 2) * v.zoom,
    );
  }
  if (selected.length !== 1) return;
  const only = selected[0];
  if (!only) return;
  for (const h of handlesFor(only)) {
    const p = handlePosition(only, h);
    const sx = (p.x - v.x) * v.zoom;
    const sy = (p.y - v.y) * v.zoom;
    ctx.fillStyle = t.handleFill;
    ctx.beginPath();
    ctx.roundRect(sx - 4, sy - 4, 8, 8, 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawCursor(
  ctx: CanvasRenderingContext2D,
  c: RemoteCursor,
  v: Viewport,
  t: BoardTheme,
): void {
  const x = (c.x - v.x) * v.zoom;
  const y = (c.y - v.y) * v.zoom;
  ctx.fillStyle = c.color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + 16);
  ctx.lineTo(x + 4.5, y + 12);
  ctx.lineTo(x + 11, y + 12);
  ctx.closePath();
  ctx.fill();
  ctx.font = `500 11px ${fonts.sans}`;
  const w = ctx.measureText(c.name).width + 12;
  ctx.beginPath();
  ctx.roundRect(x + 10, y + 14, w, 18, 6);
  ctx.fill();
  ctx.fillStyle = themes[t.name]['on-fill'];
  ctx.textBaseline = 'middle';
  ctx.fillText(c.name, x + 16, y + 23);
}

/** Paint the whole scene. `width`/`height` are CSS pixels; `dpr` maps them to device pixels. */
export function renderScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  width: number,
  height: number,
  dpr: number,
): void {
  const { viewport: v, theme: t } = scene;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = t.canvas;
  ctx.fillRect(0, 0, width, height);
  drawDots(ctx, v, width, height, t);

  ctx.save();
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, -v.x * v.zoom * dpr, -v.y * v.zoom * dpr);
  for (const s of scene.shapes) drawShape(ctx, s, t);
  if (scene.draft) drawShape(ctx, scene.draft, t);
  ctx.restore();

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSelection(ctx, scene.shapes, scene);
  if (scene.marquee) {
    const m = scene.marquee;
    ctx.fillStyle = withAlpha(t.selection, 0.08);
    ctx.strokeStyle = t.selection;
    ctx.lineWidth = 1;
    ctx.fillRect(m.x, m.y, m.w, m.h);
    ctx.strokeRect(m.x, m.y, m.w, m.h);
  }
  for (const c of scene.cursors) drawCursor(ctx, c, v, t);
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function svgShape(s: Shape, t: BoardTheme): string {
  const stroke = t.colors[s.stroke];
  const common = `stroke="${stroke}" stroke-width="${String(s.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
  const fillAttr = (f: BoardColor | 'none') =>
    f === 'none' ? 'fill="none"' : `fill="${t.colors[f]}" fill-opacity="${String(t.fillAlpha)}"`;
  switch (s.type) {
    case 'rect':
      return `<rect x="${String(s.x)}" y="${String(s.y)}" width="${String(s.w)}" height="${String(s.h)}" rx="4" ${fillAttr(s.fill)} ${common}/>`;
    case 'ellipse':
      return `<ellipse cx="${String(s.x + s.w / 2)}" cy="${String(s.y + s.h / 2)}" rx="${String(s.w / 2)}" ry="${String(s.h / 2)}" ${fillAttr(s.fill)} ${common}/>`;
    case 'line': {
      const line = `<line x1="${String(s.x1)}" y1="${String(s.y1)}" x2="${String(s.x2)}" y2="${String(s.y2)}" ${common}/>`;
      if (!s.arrow) return line;
      const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const size = Math.max(8, s.strokeWidth * 4);
      const p = (d: number) =>
        `${String(s.x2 - size * Math.cos(a + d))},${String(s.y2 - size * Math.sin(a + d))}`;
      return `${line}<polygon points="${String(s.x2)},${String(s.y2)} ${p(-Math.PI / 7)} ${p(Math.PI / 7)}" fill="${stroke}"/>`;
    }
    case 'text':
      return s.text
        .split('\n')
        .map(
          (line, i) =>
            `<text x="${String(s.x)}" y="${String(s.y + i * s.fontSize * 1.3)}" font-size="${String(s.fontSize)}" font-weight="500" font-family="${esc(fonts.sans)}" dominant-baseline="hanging" fill="${stroke}">${esc(line)}</text>`,
        )
        .join('');
    case 'path': {
      const d = s.points.reduce(
        (acc, v, i) =>
          acc + (i % 2 === 0 ? `${i === 0 ? 'M' : ' L'}${String(v)}` : ` ${String(v)}`),
        '',
      );
      return `<path d="${d}" fill="none" ${common}/>`;
    }
  }
}

/** Standalone SVG of all shapes, cropped to their bounds plus padding, in the given theme. */
export function exportSvg(shapes: Shape[], t: BoardTheme, padding = 24): string {
  const b = shapes.length > 0 ? shapes.map(bounds).reduce(mergeRect) : { x: 0, y: 0, w: 0, h: 0 };
  const x = b.x - padding;
  const y = b.y - padding;
  const w = b.w + padding * 2;
  const h = b.h + padding * 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${String(x)} ${String(y)} ${String(w)} ${String(h)}" width="${String(Math.ceil(w))}" height="${String(Math.ceil(h))}">`,
    `<rect x="${String(x)}" y="${String(y)}" width="${String(w)}" height="${String(h)}" fill="${t.canvas}"/>`,
    ...shapes.map((s) => svgShape(s, t)),
    '</svg>',
  ].join('\n');
}

function mergeRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
