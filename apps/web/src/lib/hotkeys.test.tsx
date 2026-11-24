import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMac, MOD, useHotkeys, type Hotkey } from './hotkeys';

afterEach(cleanup);

function Harness({ hotkeys, children }: { hotkeys: Hotkey[]; children?: React.ReactNode }) {
  useHotkeys(hotkeys);
  return <>{children}</>;
}

/** Dispatch a keydown from `target` (bubbles to window) and return the event. */
function press(
  key: string,
  opts: { mod?: boolean; target?: EventTarget; meta?: boolean; ctrl?: boolean } = {},
) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: opts.ctrl ?? (opts.mod === true && !isMac),
    metaKey: opts.meta ?? (opts.mod === true && isMac),
  });
  (opts.target ?? window).dispatchEvent(event);
  return event;
}

describe('useHotkeys', () => {
  it('uses Ctrl as the modifier outside macOS (jsdom)', () => {
    expect(isMac).toBe(false);
    expect(MOD).toBe('Ctrl');
  });

  it('fires a mod shortcut only when the modifier is held, and prevents the default', () => {
    const handler = vi.fn();
    render(<Harness hotkeys={[{ key: 'k', mod: true, handler }]} />);

    const plain = press('k');
    expect(handler).not.toHaveBeenCalled();
    expect(plain.defaultPrevented).toBe(false);

    const withMod = press('K', { mod: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(withMod.defaultPrevented).toBe(true);
  });

  it('does not treat Meta as the modifier outside macOS', () => {
    const handler = vi.fn();
    render(<Harness hotkeys={[{ key: 'k', mod: true, handler }]} />);
    press('k', { meta: true, ctrl: false });
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not fire a non-mod shortcut when the modifier is held', () => {
    const handler = vi.fn();
    render(<Harness hotkeys={[{ key: '?', handler }]} />);
    press('?', { mod: true });
    expect(handler).not.toHaveBeenCalled();
    press('?');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts while typing in inputs, textareas, selects and contenteditable', () => {
    const handler = vi.fn();
    const { container } = render(
      <Harness hotkeys={[{ key: '?', handler }]}>
        <input data-k="input" />
        <textarea data-k="textarea" />
        <select data-k="select" />
        <div data-k="editable" contentEditable suppressContentEditableWarning />
      </Harness>,
    );
    for (const el of container.querySelectorAll('[data-k]')) {
      // jsdom does not implement isContentEditable; emulate the browser for the editable div.
      if (el.getAttribute('data-k') === 'editable') {
        Object.defineProperty(el, 'isContentEditable', { value: true });
      }
      const e = press('?', { target: el });
      expect(e.defaultPrevented, el.getAttribute('data-k') ?? '').toBe(false);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('fires while typing when whileTyping is set', () => {
    const handler = vi.fn();
    const { container } = render(
      <Harness hotkeys={[{ key: 'k', mod: true, whileTyping: true, handler }]}>
        <input />
      </Harness>,
    );
    const e = press('k', { mod: true, target: container.querySelector('input')! });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it('runs only the first matching hotkey', () => {
    const first = vi.fn();
    const second = vi.fn();
    render(
      <Harness
        hotkeys={[
          { key: 'k', mod: true, handler: first },
          { key: 'k', mod: true, handler: second },
        ]}
      />,
    );
    press('k', { mod: true });
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('uses the latest handler after a re-render without re-binding', () => {
    const a = vi.fn();
    const b = vi.fn();
    const { rerender } = render(<Harness hotkeys={[{ key: 'k', mod: true, handler: a }]} />);
    rerender(<Harness hotkeys={[{ key: 'k', mod: true, handler: b }]} />);
    press('k', { mod: true });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('stops listening after unmount', () => {
    const handler = vi.fn();
    const { unmount } = render(<Harness hotkeys={[{ key: 'k', mod: true, handler }]} />);
    unmount();
    press('k', { mod: true });
    expect(handler).not.toHaveBeenCalled();
  });
});
