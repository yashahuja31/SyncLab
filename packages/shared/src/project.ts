import { z } from 'zod';
import { LANGUAGE_FILENAMES, type Language } from './constants.js';

/**
 * Project files (D38). A room's document holds a tree of files and folders next to the whiteboard:
 *
 * - `files` (Y.Map): entry id -> `{ kind, name, parentId }`; `parentId` null means the project root.
 * - `contents` (Y.Map): file id -> Y.Text with the file's text.
 * - The file with id `main` keeps its text in the original `monaco` Y.Text, so rooms created before
 *   projects existed keep their code and history.
 * - `meta.project` is set once the tree has been created, so deleting every file does not bring the
 *   starter file back.
 * - `drafts` (Y.Map): `<file id>:<language>` -> the file's code in a language it was switched away
 *   from, so switching back restores it for everyone in the room (D39).
 */
export const PROJECT_DOC_KEYS = {
  tree: 'files',
  contents: 'contents',
  mainText: 'monaco',
  meta: 'meta',
  initialised: 'project',
  drafts: 'drafts',
} as const;

export const MAIN_FILE_ID = 'main';

export const FILE_KINDS = ['file', 'folder'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FILE_NAME_MAX = 64;
/** Folders nested deeper than this are refused; it keeps paths short enough for the sandbox. */
export const PROJECT_DEPTH_MAX = 8;
/**
 * Longest project path. The sandbox archive is ustar, whose path is a prefix (155 bytes) and a name
 * (100 bytes) split at a slash; with names of at most 64 characters, every path up to this length
 * (plus the `src/` folder it is unpacked into) has such a slash.
 */
export const PROJECT_PATH_MAX = 180;
/** Most files one run can send to the sandbox (the total size has its own, configurable limit). */
export const MAX_RUN_FILES = 200;

const NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

/** Why a file or folder name is not allowed, or null when it is fine. */
export function fileNameError(name: string): string | null {
  if (name.length === 0) return 'Enter a name.';
  if (name.length > FILE_NAME_MAX) return `Use at most ${String(FILE_NAME_MAX)} characters.`;
  if (!NAME_PATTERN.test(name)) {
    return 'Use letters, digits, dots, dashes and underscores, and start with a letter, digit or underscore.';
  }
  return null;
}

/** A relative path such as `src/util.py`: valid names, no `.` or `..`, not too deep or long. */
export function isProjectPath(path: string): boolean {
  if (path.length === 0 || path.length > PROJECT_PATH_MAX) return false;
  const parts = path.split('/');
  return parts.length <= PROJECT_DEPTH_MAX + 1 && parts.every((p) => fileNameError(p) === null);
}

export const ProjectPathSchema = z
  .string()
  .refine(isProjectPath, 'Use a relative path made of valid file and folder names.');

/** One entry of the `files` map. Entries that fail this are ignored by readers. */
export const ProjectNodeSchema = z.object({
  kind: z.enum(FILE_KINDS),
  name: z.string().refine((n) => fileNameError(n) === null),
  parentId: z.string().min(1).max(64).nullable(),
});
export type ProjectNode = z.infer<typeof ProjectNodeSchema>;

/** A file sent with a run. */
export const ProjectFileSchema = z.object({
  path: ProjectPathSchema,
  content: z.string().max(1024 * 1024),
});
export type ProjectFile = z.infer<typeof ProjectFileSchema>;

const EXTENSION_LANGUAGES: Record<string, Language> = {
  py: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  java: 'java',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  c: 'c',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  php: 'php',
};

/** The extension a language's files get when the language is changed from the toolbar. */
export const LANGUAGE_EXTENSIONS: Record<Language, string> = {
  python: 'py',
  javascript: 'js',
  typescript: 'ts',
  java: 'java',
  cpp: 'cpp',
  c: 'c',
  csharp: 'cs',
  go: 'go',
  rust: 'rs',
  php: 'php',
};

/** Lower-case extension without the dot, or '' when there is none. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** The language a file runs as, or null for files that cannot be run (headers, text, data). */
export function languageForPath(path: string): Language | null {
  return EXTENSION_LANGUAGES[extensionOf(path)] ?? null;
}

/** `name` with its extension replaced by the language's (`main.py` -> `main.cpp`). */
export function withLanguageExtension(name: string, language: Language): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.${LANGUAGE_EXTENSIONS[language]}`;
}

/** Default entry file of a language when a run does not name one. */
export function defaultEntry(language: Language): string {
  return LANGUAGE_FILENAMES[language];
}

/**
 * Problems that would stop a set of paths from being written out as a folder: two files with the
 * same path, or a file where another path needs a folder (`a` and `a/b`). Null when they are fine.
 */
export function projectLayoutError(paths: string[]): string | null {
  const seen = new Set<string>();
  const folders = new Set<string>();
  for (const path of paths) {
    if (seen.has(path)) return `Two files have the path ${path}. Rename one of them.`;
    seen.add(path);
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'));
  }
  for (const path of seen) {
    if (folders.has(path)) return `${path} is both a file and a folder. Rename one of them.`;
  }
  return null;
}
