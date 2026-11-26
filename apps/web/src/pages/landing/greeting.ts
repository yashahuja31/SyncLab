import type { Language } from '@synclab/shared';

/** Languages the worker builds in a compile container before running (D33, D39). */
export const COMPILED_LANGUAGES = new Set<Language>(['cpp', 'c', 'csharp', 'go', 'java', 'rust']);

/**
 * What a language's starter program prints for one line of input. Every template reads a name and
 * greets it, falling back to "world"; C and C++ keep the line as typed, the others trim it.
 */
export function greeting(language: Language, input: string): string {
  const name = language === 'c' || language === 'cpp' ? input : input.trim();
  return `Hello, ${name || 'world'}!`;
}
