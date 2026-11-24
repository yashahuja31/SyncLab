import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = () => void;

/** A controllable prefers-color-scheme media query. */
function fakeDarkQuery(initial: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches: initial,
    media: '(prefers-color-scheme: dark)',
    addEventListener: vi.fn((_type: string, l: Listener) => listeners.add(l)),
    removeEventListener: vi.fn((_type: string, l: Listener) => listeners.delete(l)),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => query),
  );
  return {
    query,
    listeners,
    set(dark: boolean) {
      query.matches = dark;
      for (const l of [...listeners]) l();
    },
  };
}

/** Import a fresh copy so the store re-reads localStorage and matchMedia. */
async function loadAppearance() {
  vi.resetModules();
  return import('./appearance');
}

const attrs = () => ({
  theme: document.documentElement.getAttribute('data-theme'),
  accent: document.documentElement.getAttribute('data-accent'),
});

describe('appearance store', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('initial state', () => {
    it('reads the stored preference', async () => {
      fakeDarkQuery(false);
      localStorage.setItem('synclab:appearance', JSON.stringify({ theme: 'dark', accent: 'pink' }));
      const { useAppearance } = await loadAppearance();
      const s = useAppearance.getState();
      expect([s.theme, s.accent, s.resolved]).toEqual(['dark', 'pink', 'dark']);
    });

    it('defaults to system + blue and resolves against the OS preference', async () => {
      fakeDarkQuery(true);
      const { useAppearance } = await loadAppearance();
      const s = useAppearance.getState();
      expect([s.theme, s.accent, s.resolved]).toEqual(['system', 'blue', 'dark']);
    });

    it.each(['garbage', 'null', JSON.stringify({ theme: 'sepia', accent: 'red' })])(
      'falls back to defaults for stored value %j',
      async (raw) => {
        fakeDarkQuery(false);
        localStorage.setItem('synclab:appearance', raw);
        const { useAppearance } = await loadAppearance();
        const s = useAppearance.getState();
        expect([s.theme, s.accent, s.resolved]).toEqual(['system', 'blue', 'light']);
      },
    );

    it('resolves to light when matchMedia is unavailable', async () => {
      vi.stubGlobal('matchMedia', undefined);
      const { useAppearance, watchSystemTheme } = await loadAppearance();
      expect(useAppearance.getState().resolved).toBe('light');
      const stop = watchSystemTheme();
      expect(() => {
        stop();
      }).not.toThrow();
    });
  });

  describe('setTheme / setAccent', () => {
    it('setTheme("system") resolves against the current OS preference', async () => {
      fakeDarkQuery(true);
      const { useAppearance } = await loadAppearance();
      useAppearance.getState().setTheme('light');
      expect(attrs().theme).toBe('light');
      useAppearance.getState().setTheme('system');
      expect(useAppearance.getState().resolved).toBe('dark');
      expect(attrs().theme).toBe('dark');
    });

    it('setAccent keeps the resolved theme on the document', async () => {
      fakeDarkQuery(false);
      const { useAppearance } = await loadAppearance();
      useAppearance.getState().setTheme('dark');
      useAppearance.getState().setAccent('orange');
      expect(attrs()).toEqual({ theme: 'dark', accent: 'orange' });
    });

    it('still applies the change in memory when storage throws', async () => {
      fakeDarkQuery(false);
      const { useAppearance } = await loadAppearance();
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      expect(() => {
        useAppearance.getState().setTheme('dark');
      }).not.toThrow();
      expect(useAppearance.getState().theme).toBe('dark');
      expect(attrs().theme).toBe('dark');
    });
  });

  describe('watchSystemTheme', () => {
    it('follows OS changes while the preference is system', async () => {
      const os = fakeDarkQuery(false);
      const { useAppearance, watchSystemTheme } = await loadAppearance();
      useAppearance.getState().setAccent('green');
      const stop = watchSystemTheme();

      os.set(true);
      expect(useAppearance.getState().resolved).toBe('dark');
      expect(attrs()).toEqual({ theme: 'dark', accent: 'green' });

      os.set(false);
      expect(useAppearance.getState().resolved).toBe('light');
      expect(attrs().theme).toBe('light');
      stop();
    });

    it('ignores OS changes when an explicit theme is chosen', async () => {
      const os = fakeDarkQuery(false);
      const { useAppearance, watchSystemTheme } = await loadAppearance();
      useAppearance.getState().setTheme('light');
      const stop = watchSystemTheme();
      os.set(true);
      expect(useAppearance.getState().resolved).toBe('light');
      expect(attrs().theme).toBe('light');
      stop();
    });

    it('unsubscribes the same listener it registered', async () => {
      const os = fakeDarkQuery(false);
      const { useAppearance, watchSystemTheme } = await loadAppearance();
      const stop = watchSystemTheme();
      expect(os.listeners.size).toBe(1);
      stop();
      expect(os.listeners.size).toBe(0);
      expect(os.query.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
      expect(os.query.removeEventListener).toHaveBeenCalledWith(
        'change',
        os.query.addEventListener.mock.calls[0]?.[1],
      );
      os.set(true);
      expect(useAppearance.getState().resolved).toBe('light');
    });
  });
});
