/** Room roles, ordered from most to least privileged. */
export const ROLES = ['owner', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

/** Languages the sandbox can run (D39). Each runs in one of the RUNTIMES images. */
export const LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'java',
  'cpp',
  'c',
  'csharp',
  'go',
  'rust',
  'php',
] as const;
export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_LABELS: Record<Language, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  java: 'Java',
  cpp: 'C++',
  c: 'C',
  csharp: 'C#',
  go: 'Go',
  rust: 'Rust',
  php: 'PHP',
};

export const LANGUAGE_FILENAMES: Record<Language, string> = {
  python: 'main.py',
  javascript: 'main.js',
  typescript: 'main.ts',
  java: 'Main.java',
  cpp: 'main.cpp',
  c: 'main.c',
  csharp: 'Program.cs',
  go: 'main.go',
  rust: 'main.rs',
  php: 'main.php',
};

/**
 * Sandbox runtime images (`runtimes/<name>/Dockerfile`). C shares the C++ image (same compiler
 * suite) and TypeScript the JavaScript one (Node runs TypeScript directly).
 */
export const RUNTIMES = [
  'cpp',
  'python',
  'javascript',
  'java',
  'go',
  'rust',
  'csharp',
  'php',
] as const;
export type Runtime = (typeof RUNTIMES)[number];

export const LANGUAGE_RUNTIMES: Record<Language, Runtime> = {
  python: 'python',
  javascript: 'javascript',
  typescript: 'javascript',
  java: 'java',
  cpp: 'cpp',
  c: 'cpp',
  csharp: 'csharp',
  go: 'go',
  rust: 'rust',
  php: 'php',
};

/** Custom WebSocket close codes shared by server and client. */
export const WS_CLOSE = {
  unauthenticated: 4401,
  forbidden: 4403,
  roomDeleted: 4404,
  tooManyConnections: 4429,
  messageTooLarge: 4413,
  serverShutdown: 4503,
} as const;

/** Default limits. Each is overridable through environment variables on the server. */
export const DEFAULT_LIMITS = {
  maxMembersPerRoom: 25,
  maxRoomsPerUser: 20,
  maxYjsUpdateBytes: 256 * 1024,
  maxShapesPerRoom: 2000,
  maxConnectionsPerUser: 8,
  /** Total size of the files sent with one run. */
  maxSourceBytes: 256 * 1024,
  maxFilesPerRoom: 500,
  maxStdinBytes: 16 * 1024,
  maxQueuedJobsPerRoom: 5,
} as const;

/** Number of avatar/presence colors defined by the design tokens (--presence-0 .. --presence-7). */
export const AVATAR_COLOR_COUNT = 8;

export const THEMES = ['light', 'dark', 'system'] as const;
export type ThemePreference = (typeof THEMES)[number];

export const ACCENTS = ['blue', 'purple', 'pink', 'orange', 'green', 'graphite'] as const;
export type Accent = (typeof ACCENTS)[number];

/** Cookie and header names shared by server and web client. */
export const AUTH_COOKIES = {
  refresh: 'synclab_rt',
  csrf: 'synclab_csrf',
} as const;
export const CSRF_HEADER = 'x-csrf-token';
