import { extensionOf } from '@synclab/shared';

/** Monaco language ids by file extension; anything else opens as plain text. */
const MONACO_LANGUAGES: Record<string, string> = {
  py: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  h: 'cpp',
  c: 'c',
  cs: 'csharp',
  php: 'php',
  mts: 'typescript',
  cts: 'typescript',
  json: 'json',
  md: 'markdown',
  html: 'html',
  css: 'css',
  sh: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
  java: 'java',
  go: 'go',
  rs: 'rust',
};

export function monacoLanguageFor(path: string): string {
  return MONACO_LANGUAGES[extensionOf(path)] ?? 'plaintext';
}
