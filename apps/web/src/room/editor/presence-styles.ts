import { AVATAR_COLOR_COUNT } from '@synclab/shared';

export type PresenceUser = { id: string; name: string; color: number };

/** Awareness entries as y-monaco and the server identity stamp leave them. */
export type AwarenessEntry = { clientId: number; user: PresenceUser | null };

function colorIndex(color: number): number {
  return ((color % AVATAR_COLOR_COUNT) + AVATAR_COLOR_COUNT) % AVATAR_COLOR_COUNT;
}

/** CSS-safe quoted string for a `content:` value. */
function cssString(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&').replace(/[\n\r]/g, ' ')}"`;
}

/**
 * Builds the stylesheet for remote cursors and selections. y-monaco tags them with
 * `yRemoteSelection-<clientId>` and `yRemoteSelectionHead-<clientId>`; each collaborator gets their
 * presence color and a name flag on the caret.
 */
export function remoteSelectionCss(entries: AwarenessEntry[], selfClientId: number): string {
  return entries
    .filter((e) => e.clientId !== selfClientId && e.user)
    .map(({ clientId, user }) => {
      const i = colorIndex(user?.color ?? 0);
      const name = cssString((user?.name ?? 'Someone').slice(0, 32));
      return [
        `.yRemoteSelection-${String(clientId)} { background: var(--presence-${String(i)}-selection); }`,
        `.yRemoteSelectionHead-${String(clientId)} { border-left: 2px solid var(--presence-${String(i)}); }`,
        `.yRemoteSelectionHead-${String(clientId)}::after { content: ${name}; background: var(--presence-${String(i)}); }`,
      ].join('\n');
    })
    .join('\n');
}
