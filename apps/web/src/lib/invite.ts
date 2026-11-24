import { INVITE_CODE_PATTERN } from '@synclab/shared';

/**
 * Accepts either a bare invite code or a full invite link (".../join/<code>") and returns the code,
 * or null when the input contains neither.
 */
export function parseInviteInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const fromLink = /\/join\/([A-Za-z0-9_-]+)\/?(?:[?#].*)?$/.exec(trimmed)?.[1];
  const candidate = fromLink ?? trimmed;
  return INVITE_CODE_PATTERN.test(candidate) ? candidate : null;
}

export function inviteLink(code: string, origin: string = window.location.origin): string {
  return `${origin}/join/${code}`;
}
