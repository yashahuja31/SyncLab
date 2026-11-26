import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ACCENTS, THEMES } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { APPEARANCE_KEY } from './appearance';

/** public/theme-init.js runs before first paint; execute it as the browser would. */
const source = readFileSync(resolve(import.meta.dirname, '../../public/theme-init.js'), 'utf8');

function stubSystemDark(matches: boolean) {
  const matchMedia = vi.fn((query: string) => ({ matches, media: query }));
  vi.stubGlobal('matchMedia', matchMedia);
  return matchMedia;
}

function runInit() {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const init = new Function(source) as () => void;
  init();
  const root = document.documentElement;
  return { theme: root.getAttribute('data-theme'), accent: root.getAttribute('data-accent') };
}

describe('public/theme-init.js', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses the same storage key and value lists as src/theme/appearance.ts', () => {
    expect(source).toContain(`'${APPEARANCE_KEY}'`);
    const list = (name: string) => {
      const m = new RegExp(`var ${name} = \\[([^\\]]*)\\]`).exec(source);
      if (!m?.[1]) throw new Error(`${name} not found in theme-init.js`);
      return m[1].split(',').map((s) => s.trim().replace(/'/g, ''));
    };
    expect(list('THEMES')).toEqual([...THEMES]);
    expect(list('ACCENTS')).toEqual([...ACCENTS]);
  });

  it.each([
    [false, 'light'],
    [true, 'dark'],
  ])('defaults to the system theme (system dark = %s) and blue accent', (systemDark, expected) => {
    const mm = stubSystemDark(systemDark);
    expect(runInit()).toEqual({ theme: expected, accent: 'blue' });
    expect(mm).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
  });

  it.each([
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['system', true, 'dark'],
    ['system', false, 'light'],
  ])('stored theme %s with system dark = %s resolves to %s', (theme, systemDark, expected) => {
    stubSystemDark(systemDark);
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme, accent: 'pink' }));
    expect(runInit()).toEqual({ theme: expected, accent: 'pink' });
  });

  it.each([...ACCENTS])('applies stored accent %s', (accent) => {
    stubSystemDark(false);
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme: 'light', accent }));
    expect(runInit().accent).toBe(accent);
  });

  it('ignores invalid stored values and falls back to system + blue', () => {
    stubSystemDark(true);
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme: 'sepia', accent: 'red' }));
    expect(runInit()).toEqual({ theme: 'dark', accent: 'blue' });
  });

  it('keeps a valid field when the other one is invalid', () => {
    stubSystemDark(false);
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme: 'dark', accent: 42 }));
    expect(runInit()).toEqual({ theme: 'dark', accent: 'blue' });
  });

  it.each(['not json', '{', 'null', '"dark"', '[]', '7'])(
    'survives a malformed stored value %j',
    (raw) => {
      stubSystemDark(false);
      localStorage.setItem(APPEARANCE_KEY, raw);
      expect(runInit()).toEqual({ theme: 'light', accent: 'blue' });
    },
  );

  it('survives localStorage throwing (e.g. storage disabled)', () => {
    stubSystemDark(true);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(runInit()).toEqual({ theme: 'dark', accent: 'blue' });
  });

  it('does not query the OS preference when an explicit theme is stored', () => {
    const mm = stubSystemDark(true);
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme: 'light' }));
    expect(runInit().theme).toBe('light');
    expect(mm).not.toHaveBeenCalled();
  });

  it('puts zod in jitless mode before any module runs, keeping other zod settings', () => {
    const holder = globalThis as { __zod_globalConfig?: Record<string, unknown> };
    const previous = holder.__zod_globalConfig;
    holder.__zod_globalConfig = { customError: 'kept' };
    try {
      stubSystemDark(false);
      runInit();
      expect(holder.__zod_globalConfig).toEqual({ customError: 'kept', jitless: true });
    } finally {
      holder.__zod_globalConfig = previous;
    }
  });

  it('creates the zod config with jitless on when zod has not loaded yet (the page-load order)', () => {
    const holder = globalThis as { __zod_globalConfig?: Record<string, unknown> };
    const previous = holder.__zod_globalConfig;
    delete holder.__zod_globalConfig;
    try {
      stubSystemDark(false);
      runInit();
      expect(holder.__zod_globalConfig).toEqual({ jitless: true });
    } finally {
      holder.__zod_globalConfig = previous;
    }
  });

  it('sets jitless on the same config object the installed zod reads', () => {
    // zod is already loaded here, so the global holds zod's own config object; the script must
    // extend it in place rather than swap in a new object zod would never see.
    const live = z.config();
    const before = live.jitless;
    try {
      stubSystemDark(false);
      runInit();
      expect(z.config()).toBe(live);
      expect(z.config().jitless).toBe(true);
      expect(z.object({ n: z.number() }).safeParse({ n: 1 }).success).toBe(true);
      expect(z.object({ n: z.number() }).safeParse({ n: 'x' }).success).toBe(false);
    } finally {
      live.jitless = before;
    }
  });
});
