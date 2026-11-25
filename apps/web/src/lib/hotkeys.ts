import { useEffect, useLayoutEffect, useRef } from 'react';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Label for the platform's primary modifier key. */
export const MOD = isMac ? '⌘' : 'Ctrl';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export type Hotkey = {
  /** Lower-case key, e.g. "k", "?", "enter". */
  key: string;
  mod?: boolean;
  /** Also fire while focus is in a text field (only sensible for modifier shortcuts). */
  whileTyping?: boolean;
  handler: (event: KeyboardEvent) => void;
};

/** Global keyboard shortcuts. Handlers can change between renders without re-binding. */
export function useHotkeys(hotkeys: Hotkey[]): void {
  const ref = useRef(hotkeys);
  useLayoutEffect(() => {
    ref.current = hotkeys;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      for (const h of ref.current) {
        const modPressed = isMac ? event.metaKey : event.ctrlKey;
        if (event.key.toLowerCase() !== h.key || (h.mod ?? false) !== modPressed) continue;
        // Something closer to the focus (Monaco, the whiteboard text box) already handled it.
        if (event.defaultPrevented) continue;
        if (!h.whileTyping && isTyping(event.target)) continue;
        event.preventDefault();
        h.handler(event);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
