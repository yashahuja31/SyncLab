import { useSyncExternalStore } from 'react';

/** Tailwind's `md` breakpoint: the workspace switches from tabs to side-by-side panes here. */
export const DESKTOP_QUERY = '(min-width: 768px)';

/**
 * Whether a media query matches, updated live. Where `matchMedia` is unavailable (tests, very old
 * browsers) it reports `fallback`.
 */
export function useMediaQuery(query: string, fallback = true): boolean {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window.matchMedia !== 'function') return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => {
        list.removeEventListener('change', notify);
      };
    },
    () => (typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}
