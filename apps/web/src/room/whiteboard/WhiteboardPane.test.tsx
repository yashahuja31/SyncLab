import type { RectShape, Shape, TextShape } from '@synclab/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { TooltipProvider } from '../../components/ui/Tooltip';
import { addShape, board, readShapes } from './model';
import type * as RenderModule from './render';
import { renderScene, type Scene } from './render';
import WhiteboardPane from './WhiteboardPane';

// The real renderer needs a 2D canvas, which jsdom lacks; record what would be painted instead.
vi.mock('./render', async (importOriginal) => ({
  ...(await importOriginal<typeof RenderModule>()),
  renderScene: vi.fn(),
}));

/**
 * jsdom has no 2D canvas (getContext returns null, so nothing is painted) and no ResizeObserver;
 * the pane's interaction logic still runs. The canvas sits at (0, 0) and the initial viewport is
 * { x: -40, y: -40, zoom: 1 }, so client (cx, cy) is world (cx - 40, cy - 40).
 */
class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function fakeAwareness() {
  return {
    clientID: 1,
    getStates: () => new Map<number, unknown>(),
    on: vi.fn(),
    off: vi.fn(),
    setLocalStateField: vi.fn(),
  };
}

const rect = (id: string, x: number, y: number): RectShape => ({
  id,
  type: 'rect',
  x,
  y,
  w: 100,
  h: 60,
  fill: 'blue',
  stroke: 'blue',
  strokeWidth: 2,
  author: 'someone',
});

let doc: Y.Doc;
const shapes = (): Shape[] => readShapes(board(doc));
const texts = () => shapes().filter((s): s is TextShape => s.type === 'text');

function renderPane(readOnly = false) {
  const awareness = fakeAwareness();
  render(
    <TooltipProvider>
      <WhiteboardPane
        doc={doc}
        awareness={awareness as unknown as Awareness}
        readOnly={readOnly}
        selfId="me"
      />
    </TooltipProvider>,
  );
  const pane = screen.getByRole('application');
  const canvas = pane.querySelector('canvas');
  if (!canvas) throw new Error('canvas missing');
  return { pane, canvas, awareness };
}

const pressed = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
const key = (el: Element, k: string, init: Partial<KeyboardEventInit> = {}) => {
  fireEvent.keyDown(el, { key: k, ...init });
};
const textarea = () => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: 'Text' });

/** Start a new text at client (140, 140), i.e. world (100, 100), and type into it. */
function typeNewText(pane: HTMLElement, canvas: HTMLCanvasElement, value: string) {
  key(pane, 't');
  fireEvent.pointerDown(canvas, { clientX: 140, clientY: 140, button: 0, pointerId: 1 });
  const ta = textarea();
  if (!ta) throw new Error('text editor did not open');
  fireEvent.change(ta, { target: { value } });
  return ta;
}

beforeEach(() => {
  doc = new Y.Doc();
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  doc.destroy();
});

describe('WhiteboardPane toolbar', () => {
  it('shows every tool, styling and history controls to editors', () => {
    renderPane();
    for (const name of ['Select', 'Pan', 'Rectangle', 'Ellipse', 'Line', 'Arrow', 'Text', 'Pen']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Stroke: Ink, 2 px' })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' }).disabled).toBe(true);
    expect(pressed('Select')).toBe(true);
  });

  it('hides editing tools from viewers but keeps select, pan, zoom and export', () => {
    renderPane(true);
    expect(screen.getByRole('button', { name: 'Select' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pan' })).toBeTruthy();
    for (const name of ['Rectangle', 'Ellipse', 'Line', 'Arrow', 'Text', 'Pen', 'Undo', 'Redo']) {
      expect(screen.queryByRole('button', { name }), name).toBeNull();
    }
    expect(screen.queryByRole('button', { name: /^Stroke:/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export drawing' })).toBeTruthy();
  });

  it('switches tools with keyboard shortcuts and Escape returns to select', () => {
    const { pane } = renderPane();
    key(pane, 'r');
    expect(pressed('Rectangle')).toBe(true);
    expect(pressed('Select')).toBe(false);
    key(pane, 'T');
    expect(pressed('Text')).toBe(true);
    key(pane, 'h');
    expect(pressed('Pan')).toBe(true);
    key(pane, 'Escape');
    expect(pressed('Select')).toBe(true);
  });

  it('ignores shortcuts for editing tools when read-only', () => {
    const { pane } = renderPane(true);
    for (const k of ['r', 'o', 'l', 'a', 't', 'p']) key(pane, k);
    expect(pressed('Select')).toBe(true);
    key(pane, 'h');
    expect(pressed('Pan')).toBe(true);
  });

  it('zooms with the controls and resets to 100 percent', () => {
    renderPane();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: /^Zoom 125 percent/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Zoom 125 percent/ }));
    expect(screen.getByRole('button', { name: /^Zoom 100 percent/ })).toBeTruthy();
  });
});

describe('WhiteboardPane text editing', () => {
  it('Ctrl+Enter commits exactly one text shape, and the blur that follows adds no second one', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, 'Hello board  ');
    act(() => {
      key(ta, 'Enter', { ctrlKey: true });
      // The textarea's blur arrives while React still has the same edit session rendered.
      expect(ta.isConnected).toBe(true);
      fireEvent.blur(ta);
    });
    expect(textarea()).toBeNull();
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatchObject({
      text: 'Hello board',
      x: 100,
      y: 100,
      fontSize: 18,
      stroke: 'ink',
      author: 'me',
    });
  });

  it('clicking the canvas commits once even if the textarea then blurs', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, 'Clicked away');
    act(() => {
      fireEvent.pointerDown(canvas, { clientX: 400, clientY: 400, button: 0, pointerId: 1 });
      expect(ta.isConnected).toBe(true);
      fireEvent.blur(ta);
    });
    expect(texts().map((t) => t.text)).toEqual(['Clicked away']);
  });

  it('Escape discards the text, and the following blur does not commit it', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, 'Never mind');
    act(() => {
      key(ta, 'Escape');
      expect(ta.isConnected).toBe(true);
      fireEvent.blur(ta);
    });
    expect(textarea()).toBeNull();
    expect(shapes()).toHaveLength(0);
  });

  it('commits on blur alone (clicking elsewhere on the page)', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, 'Blurred');
    fireEvent.blur(ta);
    expect(texts().map((t) => t.text)).toEqual(['Blurred']);
  });

  it('does not create a shape for empty or whitespace-only text', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, '   \n ');
    key(ta, 'Enter', { ctrlKey: true });
    expect(shapes()).toHaveLength(0);
  });

  it('keeps the new text box focused through the click that opened it', async () => {
    const { pane, canvas } = renderPane();
    key(pane, 't');
    const notCancelled = fireEvent.pointerDown(canvas, {
      clientX: 140,
      clientY: 140,
      button: 0,
      pointerId: 1,
    });
    // jsdom skips the browser's default for a press: focusing the nearest focusable ancestor.
    // Do it by hand when the press was not cancelled, as a real browser would.
    if (notCancelled) {
      act(() => {
        pane.focus();
      });
    }
    expect(notCancelled).toBe(false);
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const ta = textarea();
    expect(ta).not.toBeNull();
    expect(document.activeElement).toBe(ta);
    key(ta as HTMLTextAreaElement, 'r');
    key(ta as HTMLTextAreaElement, 'p');
    expect(pressed('Text')).toBe(true);
  });

  it('does not change tools while typing letters that are shortcuts', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, '');
    key(ta, 'r');
    expect(pressed('Text')).toBe(true);
  });

  it('gives focus back to the board after Ctrl+Enter or Escape, so tool keys keep working', async () => {
    const { pane, canvas } = renderPane();
    const frame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const ta = typeNewText(pane, canvas, 'Kept');
    await frame();
    expect(document.activeElement).toBe(ta);
    key(ta, 'Enter', { ctrlKey: true });
    expect(document.activeElement).toBe(pane);
    const again = typeNewText(pane, canvas, 'Dropped');
    await frame();
    expect(document.activeElement).toBe(again);
    key(again, 'Escape');
    expect(document.activeElement).toBe(pane);
  });

  it('does not paint the text being edited, so it is not shown twice', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      {} as CanvasRenderingContext2D,
    );
    const paint = vi.mocked(renderScene);
    paint.mockClear();
    const existing: TextShape = {
      id: 'shp_text1',
      type: 'text',
      x: 100,
      y: 100,
      text: 'Once',
      fontSize: 18,
      stroke: 'ink',
      strokeWidth: 1,
      author: 'someone',
    };
    addShape(board(doc), existing);
    const { canvas } = renderPane();
    const frame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const painted = () => (paint.mock.lastCall?.[1] as Scene).shapes.map((sh) => sh.id);
    await frame();
    expect(painted()).toEqual(['shp_text1']);
    fireEvent.doubleClick(canvas, { clientX: 145, clientY: 150 });
    await frame();
    expect(textarea()?.value).toBe('Once');
    expect(painted()).toEqual([]);
    key(textarea() as HTMLTextAreaElement, 'Escape');
    await frame();
    expect(painted()).toEqual(['shp_text1']);
  });

  it('double-click edits existing text in place, and emptying it deletes the shape', () => {
    const existing: TextShape = {
      id: 'shp_text1',
      type: 'text',
      x: 100,
      y: 100,
      text: 'Old',
      fontSize: 18,
      stroke: 'red',
      strokeWidth: 1,
      author: 'someone',
    };
    addShape(board(doc), existing);
    const { canvas } = renderPane();
    fireEvent.doubleClick(canvas, { clientX: 145, clientY: 150 });
    const ta = textarea();
    expect(ta?.value).toBe('Old');
    fireEvent.change(ta!, { target: { value: 'New' } });
    key(ta!, 'Enter', { ctrlKey: true });
    expect(texts()).toEqual([{ ...existing, text: 'New' }]);

    fireEvent.doubleClick(canvas, { clientX: 145, clientY: 150 });
    fireEvent.change(textarea()!, { target: { value: '' } });
    key(textarea()!, 'Enter', { ctrlKey: true });
    expect(shapes()).toHaveLength(0);
  });

  it('opens no text editor for viewers', () => {
    addShape(board(doc), {
      id: 'shp_text2',
      type: 'text',
      x: 100,
      y: 100,
      text: 'Read me',
      fontSize: 18,
      stroke: 'ink',
      strokeWidth: 1,
      author: 'someone',
    });
    const { canvas } = renderPane(true);
    fireEvent.doubleClick(canvas, { clientX: 145, clientY: 150 });
    expect(textarea()).toBeNull();
  });

  it('undo works under StrictMode, as in the development server', () => {
    const awareness = fakeAwareness();
    render(
      <StrictMode>
        <TooltipProvider>
          <WhiteboardPane
            doc={doc}
            awareness={awareness as unknown as Awareness}
            readOnly={false}
            selfId="me"
          />
        </TooltipProvider>
      </StrictMode>,
    );
    const pane = screen.getByRole('application');
    const canvas = pane.querySelector('canvas');
    if (!canvas) throw new Error('canvas missing');
    const ta = typeNewText(pane, canvas, 'Strict');
    key(ta, 'Enter', { ctrlKey: true });
    expect(texts()).toHaveLength(1);
    const undoButton = screen.getByRole<HTMLButtonElement>('button', { name: 'Undo' });
    expect(undoButton.disabled).toBe(false);
    fireEvent.click(undoButton);
    expect(shapes()).toHaveLength(0);
  });

  it('Ctrl+Z undoes the committed text', () => {
    const { pane, canvas } = renderPane();
    const ta = typeNewText(pane, canvas, 'Undo me');
    key(ta, 'Enter', { ctrlKey: true });
    expect(texts()).toHaveLength(1);
    key(pane, 'z', { ctrlKey: true });
    expect(shapes()).toHaveLength(0);
    key(pane, 'z', { ctrlKey: true, shiftKey: true });
    expect(texts().map((t) => t.text)).toEqual(['Undo me']);
  });
});

describe('WhiteboardPane selection and deletion', () => {
  beforeEach(() => {
    const b = board(doc);
    addShape(b, rect('shp_rect1', 100, 100));
    addShape(b, rect('shp_rect2', 400, 100));
  });

  it('Delete removes the clicked shape only', () => {
    const { pane, canvas } = renderPane();
    // World (150, 130) is inside shp_rect1 (filled, so anywhere inside hits).
    fireEvent.pointerDown(canvas, { clientX: 190, clientY: 170, button: 0, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 190, clientY: 170, button: 0, pointerId: 1 });
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    key(pane, 'Delete');
    expect(shapes().map((s) => s.id)).toEqual(['shp_rect2']);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('Ctrl+A then Backspace removes everything', () => {
    const { pane } = renderPane();
    key(pane, 'a', { ctrlKey: true });
    key(pane, 'Backspace');
    expect(shapes()).toHaveLength(0);
  });

  it('the Delete toolbar button removes the selection', () => {
    const { pane } = renderPane();
    key(pane, 'a', { ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(shapes()).toHaveLength(0);
  });

  it('arrow keys nudge the selection by 1, or 10 with Shift', () => {
    const { pane } = renderPane();
    key(pane, 'a', { ctrlKey: true });
    key(pane, 'ArrowRight');
    key(pane, 'ArrowDown', { shiftKey: true });
    expect(shapes().map((s) => [s.id, (s as RectShape).x, (s as RectShape).y])).toEqual([
      ['shp_rect1', 101, 110],
      ['shp_rect2', 401, 110],
    ]);
  });

  it('Ctrl+D duplicates the selection with a 16 px offset, authored by this user', () => {
    const { pane } = renderPane();
    fireEvent.pointerDown(pane.querySelector('canvas')!, {
      clientX: 190,
      clientY: 170,
      button: 0,
      pointerId: 1,
    });
    key(pane, 'd', { ctrlKey: true });
    const all = shapes() as RectShape[];
    expect(all).toHaveLength(3);
    expect(all[2]).toMatchObject({ x: 116, y: 116, author: 'me', type: 'rect' });
    expect(all[2]?.id).not.toBe('shp_rect1');
  });

  it('viewers can select but cannot delete, nudge, duplicate or reorder', () => {
    const { pane } = renderPane(true);
    const before = JSON.stringify(shapes());
    key(pane, 'a', { ctrlKey: true });
    key(pane, 'Delete');
    key(pane, 'ArrowRight');
    key(pane, 'd', { ctrlKey: true });
    key(pane, '[');
    key(pane, 'z', { ctrlKey: true });
    expect(JSON.stringify(shapes())).toBe(before);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull();
  });

  it('drops a deleted shape from the selection when someone else removes it', () => {
    const { pane } = renderPane();
    key(pane, 'a', { ctrlKey: true });
    act(() => {
      // A remote change (no local origin) removes every shape.
      const b = board(doc);
      doc.transact(() => {
        b.shapes.clear();
        b.zorder.delete(0, b.zorder.length);
      });
    });
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});

describe('WhiteboardPane opening view', () => {
  /** A ResizeObserver whose callbacks the test fires, with the container measuring 800 × 600. */
  let resize: () => void = () => undefined;
  class ManualResizeObserver {
    constructor(private readonly cb: () => void) {}
    observe() {
      resize = () => {
        act(() => {
          this.cb();
        });
      };
    }
    unobserve() {}
    disconnect() {}
  }

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ManualResizeObserver);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 800, height: 600 }),
    );
    // Entirely above the default view, which starts at world y = -40.
    addShape(board(doc), rect('shp_above', 0, -200));
  });

  const clickAt = (canvas: HTMLCanvasElement, x: number, y: number) => {
    fireEvent.pointerDown(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: x, clientY: y, button: 0, pointerId: 1 });
  };

  it('scrolls to a drawing outside the default view once the canvas has a size', () => {
    const { canvas } = renderPane();
    resize();
    // Revealed view puts the drawing's top-left 40 px inside: client (90, 70) is world (50, -170).
    clickAt(canvas, 90, 70);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Zoom 100 percent/ })).toBeTruthy();
  });

  it('leaves the view alone when the user zoomed before the size was known', () => {
    const { canvas } = renderPane();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    resize();
    expect(screen.getByRole('button', { name: /^Zoom 125 percent/ })).toBeTruthy();
    clickAt(canvas, 90, 70);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('decides only once: later resizes do not move the view again', () => {
    const { canvas } = renderPane();
    resize();
    addShape(board(doc), rect('shp_far', 0, -2000));
    resize();
    clickAt(canvas, 90, 70);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });
});
