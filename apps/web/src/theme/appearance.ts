import { ACCENTS, THEMES, type Accent, type ThemePreference } from '@synclab/shared';
import { create } from 'zustand';

/** localStorage key shared with public/theme-init.js. */
export const APPEARANCE_KEY = 'synclab:appearance';

export type ResolvedTheme = 'light' | 'dark';

type AppearanceState = {
  theme: ThemePreference;
  accent: Accent;
  resolved: ResolvedTheme;
  setTheme: (theme: ThemePreference) => void;
  setAccent: (accent: Accent) => void;
};

const darkQuery = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export function resolveTheme(theme: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (theme === 'system') return systemDark ? 'dark' : 'light';
  return theme;
}

function readStored(): { theme: ThemePreference; accent: Accent } {
  try {
    const raw = JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? '{}') as Record<string, unknown>;
    const theme = THEMES.find((t) => t === raw.theme) ?? 'system';
    const accent = ACCENTS.find((a) => a === raw.accent) ?? 'blue';
    return { theme, accent };
  } catch {
    return { theme: 'system', accent: 'blue' };
  }
}

function apply(resolved: ResolvedTheme, accent: Accent): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-accent', accent);
}

function persist(theme: ThemePreference, accent: Accent): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme, accent }));
  } catch {
    // Storage can be unavailable (private mode); the in-memory state still applies.
  }
}

const initial = readStored();

export const useAppearance = create<AppearanceState>((set, get) => ({
  theme: initial.theme,
  accent: initial.accent,
  resolved: resolveTheme(initial.theme, darkQuery()?.matches ?? false),
  setTheme: (theme) => {
    const resolved = resolveTheme(theme, darkQuery()?.matches ?? false);
    apply(resolved, get().accent);
    persist(theme, get().accent);
    set({ theme, resolved });
  },
  setAccent: (accent) => {
    apply(get().resolved, accent);
    persist(get().theme, accent);
    set({ accent });
  },
}));

/** Follow OS theme changes while the preference is "system". Returns an unsubscribe function. */
export function watchSystemTheme(): () => void {
  const query = darkQuery();
  if (!query) return () => undefined;
  const onChange = () => {
    const { theme, accent } = useAppearance.getState();
    if (theme !== 'system') return;
    const resolved = resolveTheme('system', query.matches);
    apply(resolved, accent);
    useAppearance.setState({ resolved });
  };
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}
