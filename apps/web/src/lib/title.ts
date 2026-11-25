import { useEffect } from 'react';

/** Title of the landing page, also used before the app has rendered (index.html). */
export const HOME_TITLE = 'SyncLab: code, sketch and run together';

/** "Rooms · SyncLab"; the home title when there is no page name. */
export function pageTitle(name?: string): string {
  return name ? `${name} · SyncLab` : HOME_TITLE;
}

/**
 * Set the browser tab's title for the current page. Every routed page calls this, so the title
 * always follows navigation (signing in, leaving a room) instead of keeping the previous page's.
 */
export function useDocumentTitle(name?: string): void {
  useEffect(() => {
    document.title = pageTitle(name);
  }, [name]);
}
