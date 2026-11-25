import {
  BOARD_COLORS,
  MAX_PATH_POINTS,
  MAX_TEXT_LENGTH,
  newShapeId,
  STROKE_WIDTHS,
  type BoardColor,
  type Shape,
} from '@synclab/shared';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Download,
  Maximize,
  Minus,
  Plus,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';
import { IconButton } from '../../components/ui/IconButton';
import { Menu, MenuItem, Popover } from '../../components/ui/Menu';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { presence as presenceColors } from '../../design/tokens';
import { cx } from '../../lib/cx';
import { toast } from '../../lib/toast';
import { useAppearance } from '../../theme/appearance';
import type { PresenceUser } from '../editor/presence-styles';
import {
  bounds,
  DEFAULT_VIEWPORT,
  handlePosition,
  handlesFor,
  initialViewport,
  resize,
  screenToWorld,
  simplifyPoints,
  topmostAt,
  translate,
  unionBounds,
  zoomAt,
  type Handle,
  type Point,
  type Rect,
  type Viewport,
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
import { boardTheme, exportSvg, renderScene, type RemoteCursor } from './render';
import {
  ArrowIcon,
  EllipseIcon,
  HandIcon,
  LineIcon,
  PenIcon,
  RectIcon,
  SelectIcon,
  TextIcon,
} from './ToolIcons';

/** Canvas text starts at the top of the line box; CSS adds (1.3 - 1) / 2 of the size above it. */
const TEXT_HALF_LEADING = (1.3 - 1) / 2;

type Tool = 'select' | 'hand' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'pen';
type Props = { doc: Y.Doc; awareness: Awareness; readOnly: boolean; selfId: string };

type Interaction =
  | { kind: 'idle' }
  | { kind: 'pan'; start: Point; origin: Viewport }
  | { kind: 'move'; start: Point; originals: Shape[]; moved: boolean }
  | { kind: 'resize'; handle: Handle; original: Shape }
  | { kind: 'create'; start: Point }
  | { kind: 'draw'; points: number[] }
  | { kind: 'marquee'; start: Point; current: Point; additive: boolean };

type TextEdit = {
  id: string | null;
  x: number;
  y: number;
  value: string;
  fontSize: number;
  stroke: BoardColor;
};

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode; edits: boolean }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <SelectIcon />, edits: false },
  { id: 'hand', label: 'Pan', key: 'h', icon: <HandIcon />, edits: false },
  { id: 'rect', label: 'Rectangle', key: 'r', icon: <RectIcon />, edits: true },
  { id: 'ellipse', label: 'Ellipse', key: 'o', icon: <EllipseIcon />, edits: true },
  { id: 'line', label: 'Line', key: 'l', icon: <LineIcon />, edits: true },
  { id: 'arrow', label: 'Arrow', key: 'a', icon: <ArrowIcon />, edits: true },
  { id: 'text', label: 'Text', key: 't', icon: <TextIcon />, edits: true },
  { id: 'pen', label: 'Pen', key: 'p', icon: <PenIcon />, edits: true },
];

const COLOR_LABEL: Record<BoardColor, string> = {
  ink: 'Ink',
  blue: 'Blue',
  red: 'Red',
  green: 'Green',
  orange: 'Orange',
  purple: 'Purple',
  gray: 'Gray',
};

const HIT_TOLERANCE_PX = 6;
const HANDLE_TOLERANCE_PX = 8;
const POINTER_THROTTLE_MS = 40;
const TEXT_SIZE = 18;

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function accentText(): string {
  return (
    getComputedStyle(document.documentElement).getPropertyValue('--accent-text').trim() || '#0065CA'
  );
}

/**
 * Collaborative vector whiteboard on an HTML canvas. Shapes live in the room's Yjs document;
 * pointer interaction is held in refs and painted with requestAnimationFrame, so drawing never
 * re-renders React. Viewers can pan, zoom and export but not change anything (the server also drops
 * their writes).
 */
export default function WhiteboardPane({ doc, awareness, readOnly, selfId }: Props) {
  const b = useMemo(() => board(doc), [doc]);
  // Created and destroyed by the effect below. Under StrictMode, effects run twice in development;
  // a memoised manager destroyed by the first cleanup was never recreated, which left Undo dead.
  const undoRef = useRef<Y.UndoManager | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const resolved = useAppearance((s) => s.resolved);
  const accent = useAppearance((s) => s.accent);

  const [tool, setTool] = useState<Tool>('select');
  const [stroke, setStroke] = useState<BoardColor>('ink');
  const [filled, setFilled] = useState(false);
  const [strokeWidth, setStrokeWidth] = useState<number>(2);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  // Mirror of viewportRef for rendering overlays (text editor position, zoom label).
  const [view, setView] = useState<Viewport>(DEFAULT_VIEWPORT);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const textBox = useRef<HTMLTextAreaElement>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [spaceDown, setSpaceDown] = useState(false);

  // Mutable scene state read by the paint loop.
  const shapesRef = useRef<Shape[]>([]);
  const viewportRef = useRef<Viewport>(DEFAULT_VIEWPORT);
  // Set once the opening view has been decided (see reveal below).
  const revealed = useRef(false);
  const selectionRef = useRef(selection);
  const draftRef = useRef<Shape | null>(null);
  // Text shape open in the text box: not painted, so it does not show twice while editing.
  const editingIdRef = useRef<string | null>(null);
  const interaction = useRef<Interaction>({ kind: 'idle' });
  const sizeRef = useRef({ w: 0, h: 0 });
  const frame = useRef(0);
  const lastPointerSent = useRef(0);
  // accentText() reads the --accent-text CSS variable, which changes with the accent choice.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theme = useMemo(() => boardTheme(resolved, accentText()), [resolved, accent]);
  const themeRef = useRef(theme);

  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const paint = useCallback(() => {
    frame.current = 0;
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const cursors: RemoteCursor[] = [];
    for (const [clientId, state] of awareness.getStates()) {
      if (clientId === awareness.clientID) continue;
      const s = state as { user?: PresenceUser; pointer?: Point | null };
      if (!s.pointer || !s.user || s.user.id === selfId) continue;
      cursors.push({
        name: s.user.name,
        color: presenceColors[((s.user.color % 8) + 8) % 8] ?? presenceColors[0],
        x: s.pointer.x,
        y: s.pointer.y,
      });
    }
    const it = interaction.current;
    const v = viewportRef.current;
    const marquee: Rect | null =
      it.kind === 'marquee'
        ? {
            x: Math.min(it.start.x, it.current.x),
            y: Math.min(it.start.y, it.current.y),
            w: Math.abs(it.current.x - it.start.x),
            h: Math.abs(it.current.y - it.start.y),
          }
        : null;
    renderScene(
      ctx,
      {
        shapes: editingIdRef.current
          ? shapesRef.current.filter((s) => s.id !== editingIdRef.current)
          : shapesRef.current,
        viewport: v,
        theme: themeRef.current,
        selection: selectionRef.current,
        draft: draftRef.current,
        cursors,
        marquee,
      },
      sizeRef.current.w,
      sizeRef.current.h,
      window.devicePixelRatio || 1,
    );
  }, [awareness, selfId]);

  const invalidate = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(paint);
  }, [paint]);

  // The first time both the drawing and the canvas size are known, bring a drawing that lies
  // outside the default view into sight, unless the user has already panned or zoomed.
  const reveal = useCallback(() => {
    if (revealed.current) return;
    if (viewportRef.current !== DEFAULT_VIEWPORT) {
      revealed.current = true;
      return;
    }
    const next = initialViewport(shapesRef.current, sizeRef.current);
    if (next === undefined) return;
    revealed.current = true;
    if (next) {
      viewportRef.current = next;
      setView(next);
    }
  }, []);

  // Document → shapes (validated), and history availability.
  useEffect(() => {
    const sync = () => {
      shapesRef.current = readShapes(b);
      reveal();
      const ids = new Set(shapesRef.current.map((s) => s.id));
      setSelection((sel) => {
        const kept = [...sel].filter((id) => ids.has(id));
        return kept.length === sel.size ? sel : new Set(kept);
      });
      invalidate();
    };
    const undo = createUndoManager(b);
    undoRef.current = undo;
    const onHistory = () => {
      setHistory({ canUndo: undo.canUndo(), canRedo: undo.canRedo() });
    };
    sync();
    onHistory();
    b.shapes.observe(sync);
    b.zorder.observe(sync);
    undo.on('stack-item-added', onHistory);
    undo.on('stack-item-popped', onHistory);
    awareness.on('change', invalidate);
    return () => {
      b.shapes.unobserve(sync);
      b.zorder.unobserve(sync);
      undo.off('stack-item-added', onHistory);
      undo.off('stack-item-popped', onHistory);
      undo.destroy();
      if (undoRef.current === undo) undoRef.current = null;
      awareness.off('change', invalidate);
      awareness.setLocalStateField('pointer', null);
    };
  }, [b, awareness, invalidate, reveal]);

  useEffect(() => {
    themeRef.current = theme;
    invalidate();
  }, [theme, invalidate]);

  useEffect(() => {
    invalidate();
  }, [selection, invalidate]);

  // Keep the canvas backing store at device resolution.
  useEffect(() => {
    const el = container.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      const { width, height } = el.getBoundingClientRect();
      sizeRef.current = { w: width, h: height };
      cv.width = Math.max(1, Math.round(width * dpr));
      cv.height = Math.max(1, Math.round(height * dpr));
      cv.style.width = `${String(width)}px`;
      cv.style.height = `${String(height)}px`;
      reveal();
      invalidate();
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [invalidate, reveal]);

  const setViewport = useCallback(
    (v: Viewport) => {
      viewportRef.current = v;
      setView(v);
      invalidate();
    },
    [invalidate],
  );

  const localPoint = (e: { clientX: number; clientY: number }): Point => {
    const r = canvas.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  const selectedShapes = () => shapesRef.current.filter((s) => selectionRef.current.has(s.id));

  const sendPointer = (world: Point | null) => {
    const now = performance.now();
    if (world && now - lastPointerSent.current < POINTER_THROTTLE_MS) return;
    lastPointerSent.current = now;
    awareness.setLocalStateField(
      'pointer',
      world ? { x: Math.round(world.x), y: Math.round(world.y) } : null,
    );
  };

  // Each edit session is finished exactly once: a canvas click, Cmd+Enter or Escape all end it, and
  // the textarea's blur that follows (when it unmounts) must not commit it a second time.
  const finishedEdits = useRef(new WeakSet<TextEdit>());

  const cancelText = (edit: TextEdit) => {
    finishedEdits.current.add(edit);
    setTextEdit(null);
  };

  const commitText = (edit: TextEdit | null) => {
    if (edit && finishedEdits.current.has(edit)) return;
    if (edit) finishedEdits.current.add(edit);
    setTextEdit(null);
    if (!edit || readOnly) return;
    const value = edit.value.replace(/\s+$/, '');
    if (edit.id) {
      const existing = shapesRef.current.find((s) => s.id === edit.id);
      if (!existing || existing.type !== 'text') return;
      if (!value) deleteShapes(b, [edit.id]);
      else if (value !== existing.text) putShapes(b, [{ ...existing, text: value }]);
      return;
    }
    if (!value) return;
    const shape: Shape = {
      id: newShapeId(),
      type: 'text',
      x: edit.x,
      y: edit.y,
      text: value,
      fontSize: edit.fontSize,
      stroke: edit.stroke,
      strokeWidth: 1,
      author: selfId,
    };
    addShape(b, shape);
    setSelection(new Set([shape.id]));
  };

  const startTextEdit = (world: Point, existing: Shape | null) => {
    if (existing?.type === 'text') {
      setTextEdit({
        id: existing.id,
        x: existing.x,
        y: existing.y,
        value: existing.text,
        fontSize: existing.fontSize,
        stroke: existing.stroke,
      });
      setSelection(new Set([existing.id]));
    } else {
      setTextEdit({ id: null, x: world.x, y: world.y, value: '', fontSize: TEXT_SIZE, stroke });
    }
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (textEdit) {
      commitText(textEdit);
      return;
    }
    container.current?.focus();
    const screen = localPoint(e);
    const v = viewportRef.current;
    const world = screenToWorld(screen, v);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (e.button === 1 || tool === 'hand' || spaceDown) {
      interaction.current = { kind: 'pan', start: screen, origin: v };
      return;
    }
    const tol = HIT_TOLERANCE_PX / v.zoom;

    if (tool === 'select' || readOnly) {
      const sel = selectedShapes();
      const only = sel.length === 1 ? sel[0] : undefined;
      if (only && !readOnly) {
        for (const h of handlesFor(only)) {
          const hp = handlePosition(only, h);
          if (Math.hypot(hp.x - world.x, hp.y - world.y) <= HANDLE_TOLERANCE_PX / v.zoom) {
            interaction.current = { kind: 'resize', handle: h, original: only };
            return;
          }
        }
      }
      const hit = topmostAt(shapesRef.current, world, tol);
      if (hit) {
        let next = selectionRef.current;
        if (e.shiftKey) {
          next = new Set(next);
          if (next.has(hit.id)) next.delete(hit.id);
          else next.add(hit.id);
        } else if (!next.has(hit.id)) {
          next = new Set([hit.id]);
        }
        setSelection(next);
        selectionRef.current = next;
        if (!readOnly) {
          interaction.current = {
            kind: 'move',
            start: world,
            originals: shapesRef.current.filter((s) => next.has(s.id)),
            moved: false,
          };
        }
        return;
      }
      if (!e.shiftKey) setSelection(new Set());
      interaction.current = {
        kind: 'marquee',
        start: screen,
        current: screen,
        additive: e.shiftKey,
      };
      return;
    }

    if (tool === 'text') {
      // The browser's default for this press is to focus the board (the nearest focusable
      // ancestor), which would take focus from the new text box, close it, and send the typing to
      // the tool shortcuts. Cancel that default; the text box focuses itself after the click.
      e.preventDefault();
      e.currentTarget.releasePointerCapture(e.pointerId);
      const hit = topmostAt(shapesRef.current, world, tol);
      startTextEdit(world, hit?.type === 'text' ? hit : null);
      return;
    }
    if (tool === 'pen') {
      interaction.current = { kind: 'draw', points: [world.x, world.y] };
      return;
    }
    interaction.current = { kind: 'create', start: world };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = localPoint(e);
    const v = viewportRef.current;
    const world = screenToWorld(screen, v);
    sendPointer(world);
    const it = interaction.current;
    switch (it.kind) {
      case 'idle':
        return;
      case 'pan':
        setViewport({
          zoom: it.origin.zoom,
          x: it.origin.x - (screen.x - it.start.x) / it.origin.zoom,
          y: it.origin.y - (screen.y - it.start.y) / it.origin.zoom,
        });
        return;
      case 'move': {
        const dx = world.x - it.start.x;
        const dy = world.y - it.start.y;
        if (!it.moved && Math.hypot(dx, dy) * v.zoom < 2) return;
        it.moved = true;
        const moved = new Map(it.originals.map((s) => [s.id, translate(s, dx, dy)]));
        shapesRef.current = shapesRef.current.map((s) => moved.get(s.id) ?? s);
        invalidate();
        return;
      }
      case 'resize': {
        const next = resize(it.original, it.handle, world);
        shapesRef.current = shapesRef.current.map((s) => (s.id === next.id ? next : s));
        invalidate();
        return;
      }
      case 'create': {
        const common = { id: 'shp_draft', stroke, strokeWidth, author: selfId };
        const box = {
          x: Math.min(it.start.x, world.x),
          y: Math.min(it.start.y, world.y),
          w: Math.abs(world.x - it.start.x),
          h: Math.abs(world.y - it.start.y),
        };
        if (e.shiftKey && (tool === 'rect' || tool === 'ellipse'))
          box.w = box.h = Math.max(box.w, box.h);
        draftRef.current =
          tool === 'rect' || tool === 'ellipse'
            ? { ...common, type: tool, ...box, fill: filled ? stroke : 'none' }
            : {
                ...common,
                type: 'line',
                x1: it.start.x,
                y1: it.start.y,
                x2: world.x,
                y2: world.y,
                arrow: tool === 'arrow',
              };
        invalidate();
        return;
      }
      case 'draw':
        // Stop extending the stroke at the schema limit; longer paths would be rejected on read.
        if (it.points.length < MAX_PATH_POINTS * 2) it.points.push(world.x, world.y);
        draftRef.current = {
          id: 'shp_draft',
          type: 'path',
          points: it.points,
          stroke,
          strokeWidth,
          author: selfId,
        };
        invalidate();
        return;
      case 'marquee':
        it.current = screen;
        invalidate();
        return;
    }
  };

  const onPointerUp = () => {
    const it = interaction.current;
    interaction.current = { kind: 'idle' };
    const draft = draftRef.current;
    draftRef.current = null;
    switch (it.kind) {
      case 'move':
        if (it.moved) {
          const ids = new Set(it.originals.map((s) => s.id));
          putShapes(
            b,
            shapesRef.current.filter((s) => ids.has(s.id)),
          );
        }
        break;
      case 'resize': {
        const next = shapesRef.current.find((s) => s.id === it.original.id);
        if (next) putShapes(b, [next]);
        break;
      }
      case 'create':
      case 'draw': {
        if (!draft) break;
        const bx = bounds(draft);
        const big =
          draft.type === 'line'
            ? Math.hypot(bx.w, bx.h) > 3
            : bx.w > 3 || bx.h > 3 || draft.type === 'path';
        if (!big) break;
        const shape: Shape =
          draft.type === 'path'
            ? {
                ...draft,
                id: newShapeId(),
                points: simplifyPoints(draft.points, 1.5 / viewportRef.current.zoom),
              }
            : { ...draft, id: newShapeId() };
        addShape(b, shape);
        if (draft.type !== 'path') {
          setSelection(new Set([shape.id]));
          setTool('select');
        }
        break;
      }
      case 'marquee': {
        const v = viewportRef.current;
        const a = screenToWorld(it.start, v);
        const c = screenToWorld(it.current, v);
        const box = {
          x: Math.min(a.x, c.x),
          y: Math.min(a.y, c.y),
          x2: Math.max(a.x, c.x),
          y2: Math.max(a.y, c.y),
        };
        if (box.x2 - box.x > 2 / v.zoom || box.y2 - box.y > 2 / v.zoom) {
          const hits = shapesRef.current.filter((s) => {
            const sb = bounds(s);
            return sb.x <= box.x2 && sb.x + sb.w >= box.x && sb.y <= box.y2 && sb.y + sb.h >= box.y;
          });
          setSelection(
            new Set([...(it.additive ? selectionRef.current : []), ...hits.map((s) => s.id)]),
          );
        }
        break;
      }
      default:
        break;
    }
    invalidate();
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const v = viewportRef.current;
    if (e.ctrlKey || e.metaKey) {
      setViewport(zoomAt(v, localPoint(e), Math.exp(-e.deltaY * 0.01)));
    } else {
      setViewport({ ...v, x: v.x + e.deltaX / v.zoom, y: v.y + e.deltaY / v.zoom });
    }
  };

  const fit = useCallback(() => {
    const r = unionBounds(shapesRef.current);
    const { w, h } = sizeRef.current;
    if (!r || w === 0) {
      setViewport(DEFAULT_VIEWPORT);
      return;
    }
    const zoom = Math.min(
      2,
      Math.max(0.1, Math.min((w - 96) / Math.max(r.w, 1), (h - 160) / Math.max(r.h, 1))),
    );
    setViewport({ zoom, x: r.x + r.w / 2 - w / 2 / zoom, y: r.y + r.h / 2 - h / 2 / zoom });
  }, [setViewport]);

  const zoomBy = (factor: number) => {
    const { w, h } = sizeRef.current;
    setViewport(zoomAt(viewportRef.current, { x: w / 2, y: h / 2 }, factor));
  };

  const deleteSelection = () => {
    if (readOnly || selection.size === 0) return;
    deleteShapes(b, [...selection]);
    setSelection(new Set());
  };

  const duplicateSelection = () => {
    if (readOnly) return;
    const copies = selectedShapes().map((s) => ({
      ...translate(s, 16, 16),
      id: newShapeId(),
      author: selfId,
    }));
    if (copies.length === 0) return;
    for (const c of copies) addShape(b, c);
    setSelection(new Set(copies.map((c) => c.id)));
  };

  const restyleSelection = (patch: {
    stroke?: BoardColor;
    strokeWidth?: number;
    filled?: boolean;
  }) => {
    if (readOnly) return;
    const updated = selectedShapes().map((s) => {
      let next: Shape = { ...s };
      if (patch.stroke) next = { ...next, stroke: patch.stroke };
      if (patch.strokeWidth && next.type !== 'text')
        next = { ...next, strokeWidth: patch.strokeWidth };
      if (
        (next.type === 'rect' || next.type === 'ellipse') &&
        (patch.filled !== undefined || patch.stroke)
      ) {
        const fillOn = patch.filled ?? next.fill !== 'none';
        next = { ...next, fill: fillOn ? next.stroke : 'none' };
      }
      return next;
    });
    putShapes(b, updated);
  };

  const exportPng = () => {
    const shapes = shapesRef.current;
    const r = unionBounds(shapes);
    if (!r) {
      toast('Nothing to export yet', { description: 'Draw something on the board first.' });
      return;
    }
    const pad = 24;
    const scale = 2;
    const out = document.createElement('canvas');
    out.width = Math.ceil((r.w + pad * 2) * scale);
    out.height = Math.ceil((r.h + pad * 2) * scale);
    const ctx = out.getContext('2d');
    if (!ctx) return;
    renderScene(
      ctx,
      {
        shapes,
        viewport: { x: r.x - pad, y: r.y - pad, zoom: 1 },
        theme: { ...themeRef.current, dot: themeRef.current.canvas },
        selection: new Set(),
        draft: null,
        cursors: [],
        marquee: null,
      },
      out.width / scale,
      out.height / scale,
      scale,
    );
    out.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'synclab-whiteboard.png');
    }, 'image/png');
  };

  const exportVector = () => {
    if (shapesRef.current.length === 0) {
      toast('Nothing to export yet', { description: 'Draw something on the board first.' });
      return;
    }
    downloadBlob(
      new Blob([exportSvg(shapesRef.current, themeRef.current)], { type: 'image/svg+xml' }),
      'synclab-whiteboard.svg',
    );
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (textEdit) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (key === ' ') {
      setSpaceDown(true);
      e.preventDefault();
      return;
    }
    if (mod && key === 'z') {
      e.preventDefault();
      if (readOnly) return;
      if (e.shiftKey) undoRef.current?.redo();
      else undoRef.current?.undo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      if (!readOnly) undoRef.current?.redo();
      return;
    }
    if (mod && key === 'd') {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (mod && key === 'a') {
      e.preventDefault();
      setSelection(new Set(shapesRef.current.map((s) => s.id)));
      return;
    }
    if (mod) return;
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (key === 'escape') {
      setSelection(new Set());
      setTool('select');
      return;
    }
    if (key === ']' || key === '[') {
      if (!readOnly && selection.size > 0)
        reorder(b, [...selection], key === ']' ? 'front' : 'back');
      return;
    }
    if (key.startsWith('arrow') && selection.size > 0 && !readOnly) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
      const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
      putShapes(
        b,
        selectedShapes().map((s) => translate(s, dx, dy)),
      );
      return;
    }
    const t = TOOLS.find((x) => x.key === key);
    if (t && (!t.edits || !readOnly)) setTool(t.id);
  };

  const hasSelection = selection.size > 0 && !readOnly;
  const v = view;
  // Focus the text box once per editing session, after the click that opened it has finished
  // (focusing during the click loses to the browser's own focus handling).
  const editKey = textEdit
    ? `${textEdit.id ?? 'new'}:${String(textEdit.x)}:${String(textEdit.y)}`
    : null;
  const editingId = textEdit?.id ?? null;
  useEffect(() => {
    editingIdRef.current = editingId;
    invalidate();
  }, [editingId, invalidate]);

  useEffect(() => {
    if (!editKey) return;
    const frame = requestAnimationFrame(() => {
      const el = textBox.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [editKey]);

  const editing =
    textEdit !== null
      ? {
          left: (textEdit.x - v.x) * v.zoom,
          top: (textEdit.y - v.y) * v.zoom,
          fontSize: textEdit.fontSize * v.zoom,
        }
      : null;
  const cursor =
    tool === 'hand' || spaceDown
      ? 'grab'
      : tool === 'text'
        ? 'text'
        : tool === 'select' || readOnly
          ? 'default'
          : 'crosshair';

  return (
    <div
      ref={container}
      tabIndex={0}
      role="application"
      aria-label="Shared whiteboard. Press V to select, R rectangle, O ellipse, L line, A arrow, T text, P pen."
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === ' ') setSpaceDown(false);
      }}
      className="@container relative h-full w-full overflow-hidden bg-canvas outline-none"
      data-testid="whiteboard"
    >
      <canvas
        ref={canvas}
        className="block touch-none select-none"
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          sendPointer(null);
        }}
        onWheel={onWheel}
        onDoubleClick={(e) => {
          if (readOnly) return;
          const world = screenToWorld(localPoint(e), viewportRef.current);
          const hit = topmostAt(
            shapesRef.current,
            world,
            HIT_TOLERANCE_PX / viewportRef.current.zoom,
          );
          if (hit?.type === 'text') startTextEdit(world, hit);
        }}
      />

      {editing && textEdit && (
        <textarea
          ref={textBox}
          aria-label="Text"
          value={textEdit.value}
          onChange={(e) => {
            setTextEdit({ ...textEdit, value: e.target.value });
          }}
          onBlur={() => {
            commitText(textEdit);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancelText(textEdit);
              container.current?.focus();
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              commitText(textEdit);
              container.current?.focus();
            }
          }}
          maxLength={MAX_TEXT_LENGTH}
          rows={Math.max(1, textEdit.value.split('\n').length)}
          className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 font-medium text-fg outline-none"
          style={{
            left: editing.left,
            top: editing.top - TEXT_HALF_LEADING * editing.fontSize,
            fontSize: editing.fontSize,
            lineHeight: 1.3,
            minWidth: 120,
            color: theme.colors[textEdit.stroke],
          }}
        />
      )}

      {/* Tool palette */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-3">
        <div className="glass pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1 shadow-2">
          {TOOLS.filter((t) => !t.edits || !readOnly).map((t) => (
            <IconButton
              key={t.id}
              label={t.label}
              shortcut={[t.key.toUpperCase()]}
              size="sm"
              active={tool === t.id}
              onClick={() => {
                setTool(t.id);
              }}
              className="rounded-full"
            >
              {t.icon}
            </IconButton>
          ))}
          {!readOnly && (
            <>
              <span className="mx-1 h-5 w-px shrink-0 bg-separator" aria-hidden="true" />
              <Popover
                side="top"
                trigger={
                  <button
                    type="button"
                    aria-label={`Stroke: ${COLOR_LABEL[stroke]}, ${String(strokeWidth)} px${filled ? ', filled' : ''}`}
                    className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-fill"
                  >
                    <span
                      className="size-4 rounded-full border-2"
                      style={{
                        borderColor: theme.colors[stroke],
                        background: filled ? theme.colors[stroke] : 'transparent',
                      }}
                    />
                  </button>
                }
              >
                <div className="flex w-56 flex-col gap-3">
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color">
                    {BOARD_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={stroke === c}
                        aria-label={COLOR_LABEL[c]}
                        title={COLOR_LABEL[c]}
                        onClick={() => {
                          setStroke(c);
                          restyleSelection({ stroke: c });
                        }}
                        className={cx(
                          'size-6 rounded-full ring-offset-2 ring-offset-surface',
                          stroke === c && 'ring-2 ring-border-strong',
                        )}
                        style={{ background: theme.colors[c] }}
                      />
                    ))}
                  </div>
                  <SegmentedControl<'none' | 'fill'>
                    label="Fill"
                    size="sm"
                    value={filled ? 'fill' : 'none'}
                    onChange={(f) => {
                      setFilled(f === 'fill');
                      restyleSelection({ filled: f === 'fill' });
                    }}
                    segments={[
                      { value: 'none', label: 'Outline' },
                      { value: 'fill', label: 'Filled' },
                    ]}
                  />
                  <SegmentedControl<string>
                    label="Stroke width"
                    size="sm"
                    value={String(strokeWidth)}
                    onChange={(w) => {
                      setStrokeWidth(Number(w));
                      restyleSelection({ strokeWidth: Number(w) });
                    }}
                    segments={STROKE_WIDTHS.map((w) => ({
                      value: String(w),
                      label: `${String(w)}px`,
                    }))}
                  />
                </div>
              </Popover>
              <span className="mx-1 h-5 w-px shrink-0 bg-separator" aria-hidden="true" />
              <IconButton
                label="Undo"
                shortcut={['Ctrl', 'Z']}
                size="sm"
                disabled={!history.canUndo}
                onClick={() => undoRef.current?.undo()}
              >
                <Undo2 size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton
                label="Redo"
                shortcut={['Ctrl', 'Shift', 'Z']}
                size="sm"
                disabled={!history.canRedo}
                onClick={() => undoRef.current?.redo()}
              >
                <Redo2 size={16} strokeWidth={1.5} />
              </IconButton>
            </>
          )}
          {hasSelection && (
            <>
              <span className="mx-1 h-5 w-px shrink-0 bg-separator" aria-hidden="true" />
              <IconButton
                label="Duplicate"
                shortcut={['Ctrl', 'D']}
                size="sm"
                onClick={duplicateSelection}
              >
                <Copy size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton
                label="Bring to front"
                shortcut={[']']}
                size="sm"
                onClick={() => {
                  reorder(b, [...selection], 'front');
                }}
              >
                <ArrowUpToLine size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton
                label="Send to back"
                shortcut={['[']}
                size="sm"
                onClick={() => {
                  reorder(b, [...selection], 'back');
                }}
              >
                <ArrowDownToLine size={16} strokeWidth={1.5} />
              </IconButton>
              <IconButton label="Delete" shortcut={['Del']} size="sm" onClick={deleteSelection}>
                <Trash2 size={16} strokeWidth={1.5} />
              </IconButton>
            </>
          )}
        </div>
      </div>

      {/* Zoom */}
      <div className="glass absolute bottom-4 left-4 hidden items-center gap-0.5 rounded-full p-1 shadow-2 sm:flex @max-[760px]:bottom-16">
        <IconButton
          label="Zoom out"
          size="sm"
          onClick={() => {
            zoomBy(1 / 1.25);
          }}
        >
          <Minus size={15} strokeWidth={1.5} />
        </IconButton>
        <button
          type="button"
          onClick={() => {
            setViewport({ ...viewportRef.current, zoom: 1 });
          }}
          className="h-7 min-w-12 rounded-full px-1 text-xs font-medium tabular-nums text-fg-secondary hover:bg-fill hover:text-fg"
          aria-label={`Zoom ${String(Math.round(view.zoom * 100))} percent. Reset to 100 percent`}
        >
          {Math.round(view.zoom * 100)}%
        </button>
        <IconButton
          label="Zoom in"
          size="sm"
          onClick={() => {
            zoomBy(1.25);
          }}
        >
          <Plus size={15} strokeWidth={1.5} />
        </IconButton>
        <IconButton label="Fit drawing" size="sm" onClick={fit}>
          <Maximize size={14} strokeWidth={1.5} />
        </IconButton>
      </div>

      {/* Export */}
      <div className="absolute right-3 top-3">
        <Menu
          trigger={
            <IconButton label="Export drawing" className="glass rounded-full shadow-1">
              <Download size={16} strokeWidth={1.5} />
            </IconButton>
          }
        >
          <MenuItem onSelect={exportPng}>Export as PNG</MenuItem>
          <MenuItem onSelect={exportVector}>Export as SVG</MenuItem>
        </Menu>
      </div>
    </div>
  );
}
