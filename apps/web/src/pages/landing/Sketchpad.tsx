import { Circle, Eraser, MoveUpRight, Pencil, Square, Undo2 } from 'lucide-react';
import { useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cx } from '../../lib/cx';

type Tool = 'rect' | 'ellipse' | 'arrow' | 'pen';
type Point = { x: number; y: number };
export type Sketch =
  { kind: 'rect' | 'ellipse' | 'arrow'; from: Point; to: Point } | { kind: 'pen'; points: Point[] };

const TOOLS: { value: Tool; label: string; icon: ReactNode }[] = [
  { value: 'rect', label: 'Rectangle', icon: <Square size={16} strokeWidth={1.5} /> },
  { value: 'ellipse', label: 'Ellipse', icon: <Circle size={16} strokeWidth={1.5} /> },
  { value: 'arrow', label: 'Arrow', icon: <MoveUpRight size={16} strokeWidth={1.5} /> },
  { value: 'pen', label: 'Pen', icon: <Pencil size={16} strokeWidth={1.5} /> },
];
const MAX_SHAPES = 60;
const STROKE = { stroke: 'var(--fg)', strokeWidth: 2, fill: 'none' } as const;

/** One shape as SVG; tiny drags (a click) draw nothing. */
export function SketchShape({ shape, markerId }: { shape: Sketch; markerId: string }) {
  if (shape.kind === 'pen') {
    if (shape.points.length < 2) return null;
    return (
      <polyline
        points={shape.points.map((p) => `${String(p.x)},${String(p.y)}`).join(' ')}
        style={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  const { from, to } = shape;
  if (Math.abs(to.x - from.x) < 3 && Math.abs(to.y - from.y) < 3) return null;
  if (shape.kind === 'arrow') {
    return (
      <line
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        style={{ ...STROKE, stroke: 'var(--accent-text)' }}
        markerEnd={`url(#${markerId})`}
      />
    );
  }
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  const w = Math.abs(to.x - from.x);
  const h = Math.abs(to.y - from.y);
  return shape.kind === 'rect' ? (
    <rect x={x} y={y} width={w} height={h} rx={6} style={STROKE} />
  ) : (
    <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} style={STROKE} />
  );
}

/**
 * A small taste of the whiteboard: draw rectangles, ellipses, arrows and freehand lines. It runs
 * only in this page; nothing is saved or sent anywhere.
 */
export function Sketchpad() {
  const [tool, setTool] = useState<Tool>('rect');
  const [shapes, setShapes] = useState<Sketch[]>([]);
  const [draft, setDraft] = useState<Sketch | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const markerId = `${useId().replaceAll(':', '')}-arrow`;

  const at = (e: PointerEvent): Point => {
    const box = svg.current?.getBoundingClientRect();
    return {
      x: Math.round(e.clientX - (box?.left ?? 0)),
      y: Math.round(e.clientY - (box?.top ?? 0)),
    };
  };
  const start = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = at(e);
    setDraft(tool === 'pen' ? { kind: 'pen', points: [p] } : { kind: tool, from: p, to: p });
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!draft) return;
    const p = at(e);
    setDraft(
      draft.kind === 'pen' ? { kind: 'pen', points: [...draft.points, p] } : { ...draft, to: p },
    );
  };
  const end = () => {
    if (!draft) return;
    setShapes((list) => [...list, draft].slice(-MAX_SHAPES));
    setDraft(null);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-md border border-separator bg-surface shadow-1">
      <div className="flex flex-wrap items-center gap-1 border-b border-separator px-2 py-1.5">
        <div role="group" aria-label="Drawing tool" className="flex gap-1">
          {TOOLS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-label={t.label}
              aria-pressed={tool === t.value}
              title={t.label}
              onClick={() => {
                setTool(t.value);
              }}
              className={cx(
                'flex size-8 items-center justify-center rounded-sm outline-none transition-colors duration-(--dur-fast) focus-visible:ring-2 focus-visible:ring-accent-text',
                tool === t.value
                  ? 'bg-accent-soft text-accent-text'
                  : 'text-fg-secondary hover:bg-fill hover:text-fg',
              )}
            >
              {t.icon}
            </button>
          ))}
        </div>
        <span className="mx-1 h-5 w-px bg-separator" aria-hidden="true" />
        <button
          type="button"
          aria-label="Undo"
          title="Undo"
          disabled={shapes.length === 0}
          onClick={() => {
            setShapes((list) => list.slice(0, -1));
          }}
          className="flex size-8 items-center justify-center rounded-sm text-fg-secondary outline-none hover:bg-fill hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-text disabled:opacity-45"
        >
          <Undo2 size={16} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          aria-label="Clear"
          title="Clear"
          disabled={shapes.length === 0}
          onClick={() => {
            setShapes([]);
          }}
          className="flex size-8 items-center justify-center rounded-sm text-fg-secondary outline-none hover:bg-fill hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-text disabled:opacity-45"
        >
          <Eraser size={16} strokeWidth={1.5} />
        </button>
        <span className="ml-auto pr-1 text-xs text-fg-secondary" aria-live="polite">
          {shapes.length === 0
            ? 'Drag on the board to draw'
            : `${String(shapes.length)} ${shapes.length === 1 ? 'shape' : 'shapes'}`}
        </span>
      </div>
      <svg
        ref={svg}
        role="img"
        aria-label={`Sketch board with ${String(shapes.length)} ${shapes.length === 1 ? 'shape' : 'shapes'}`}
        className="dot-grid block h-64 w-full touch-none cursor-crosshair select-none"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" style={{ fill: 'var(--accent-text)' }} />
          </marker>
        </defs>
        {shapes.map((s, i) => (
          <SketchShape key={i} shape={s} markerId={markerId} />
        ))}
        {draft && <SketchShape shape={draft} markerId={markerId} />}
      </svg>
    </div>
  );
}
