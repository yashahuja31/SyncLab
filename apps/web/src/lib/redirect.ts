/**
 * Only allow same-origin relative paths as post-login redirect targets. Rejects protocol-relative
 * ("//evil.example") and backslash ("/\evil.example") forms, which browsers treat as other origins.
 */
export function safeNext(value: string | null, fallback = '/rooms'): string {
  if (!value?.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}
