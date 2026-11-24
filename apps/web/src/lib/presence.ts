import { AVATAR_COLOR_COUNT } from '@synclab/shared';

/**
 * Up to two initials for an avatar, e.g. "Ada Lovelace" -> "AL". Words that do not start with a
 * letter or digit (such as a "(you)" suffix) are skipped.
 */
export function initials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const first = parts[0]?.[0] ?? '?';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase();
}

/** CSS variable for a user's presence color; out-of-range indexes wrap around. */
export function presenceVar(color: number): string {
  const index = ((color % AVATAR_COLOR_COUNT) + AVATAR_COLOR_COUNT) % AVATAR_COLOR_COUNT;
  return `var(--presence-${String(index)})`;
}
