/**
 * Design tokens: the single source of truth for color, type, radius, shadow and motion.
 * `npm run tokens -w @synclab/web` writes `src/styles/tokens.css` from this file, and
 * `tokens.test.ts` checks WCAG contrast for every text/background pair.
 */
import { ACCENTS, type Accent } from '@synclab/shared';

export type ThemeName = 'light' | 'dark';

export type ThemeColors = {
  canvas: string;
  surface: string;
  'surface-2': string;
  'surface-3': string;
  fg: string;
  'fg-secondary': string;
  'fg-tertiary': string;
  separator: string;
  'border-strong': string;
  fill: string;
  'fill-strong': string;
  glass: string;
  'glass-highlight': string;
  scrim: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  'danger-fill': string;
  'on-fill': string;
  /** Logo: brace strokes and the two collaborator carets (fixed brand colors, see logos/). */
  'brand-ink': string;
  'brand-caret-a': string;
  'brand-caret-b': string;
  /** App-icon tile and the strokes drawn on it (identical in both themes). */
  'brand-tile': string;
  'brand-on-tile': string;
};

export const themes: Record<ThemeName, ThemeColors> = {
  light: {
    canvas: '#F5F5F7',
    surface: '#FFFFFF',
    'surface-2': '#FAFAFC',
    'surface-3': '#F0F0F3',
    fg: '#1D1D1F',
    'fg-secondary': '#6E6E73',
    'fg-tertiary': '#8D8D92',
    separator: 'rgba(0, 0, 0, 0.08)',
    'border-strong': 'rgba(0, 0, 0, 0.14)',
    fill: 'rgba(0, 0, 0, 0.04)',
    'fill-strong': 'rgba(0, 0, 0, 0.07)',
    glass: 'rgba(255, 255, 255, 0.72)',
    'glass-highlight': 'rgba(255, 255, 255, 0.65)',
    scrim: 'rgba(0, 0, 0, 0.30)',
    success: '#1C7637',
    warning: '#945700',
    danger: '#C4271F',
    info: '#0065CA',
    'danger-fill': '#C4271F',
    'on-fill': '#FFFFFF',
    'brand-ink': '#1D1D1F',
    'brand-caret-a': '#0071E3',
    'brand-caret-b': '#FF9F0A',
    'brand-tile': '#1C1C1E',
    'brand-on-tile': '#F5F5F7',
  },
  dark: {
    canvas: '#101012',
    surface: '#1C1C1E',
    'surface-2': '#2C2C2E',
    'surface-3': '#3A3A3C',
    fg: '#F5F5F7',
    'fg-secondary': '#A1A1A6',
    'fg-tertiary': '#7C7C80',
    separator: 'rgba(255, 255, 255, 0.10)',
    'border-strong': 'rgba(255, 255, 255, 0.16)',
    fill: 'rgba(255, 255, 255, 0.06)',
    'fill-strong': 'rgba(255, 255, 255, 0.10)',
    glass: 'rgba(28, 28, 30, 0.72)',
    'glass-highlight': 'rgba(255, 255, 255, 0.06)',
    scrim: 'rgba(0, 0, 0, 0.50)',
    success: '#4CD474',
    warning: '#FFC048',
    danger: '#FF8079',
    info: '#5DABFF',
    'danger-fill': '#C4271F',
    'on-fill': '#FFFFFF',
    'brand-ink': '#F5F5F7',
    'brand-caret-a': '#2997FF',
    'brand-caret-b': '#FF9F0A',
    'brand-tile': '#1C1C1E',
    'brand-on-tile': '#F5F5F7',
  },
};

/** Soft (tinted) background alpha for semantic and accent colors. */
export const SOFT_ALPHA: Record<ThemeName, number> = { light: 0.1, dark: 0.14 };

export type AccentColors = { fill: string; text: Record<ThemeName, string> };

export const accents: Record<Accent, AccentColors> = {
  blue: { fill: '#0071E3', text: { light: '#0065CA', dark: '#54ACFF' } },
  purple: { fill: '#7D3AC1', text: { light: '#7D3AC1', dark: '#C291FF' } },
  pink: { fill: '#C2185B', text: { light: '#B0174F', dark: '#FF79AE' } },
  orange: { fill: '#B35000', text: { light: '#A34800', dark: '#FF9F40' } },
  green: { fill: '#1F7A3A', text: { light: '#1A7334', dark: '#4CD474' } },
  graphite: { fill: '#55555A', text: { light: '#48484D', dark: '#C7C7CC' } },
};

export const ACCENT_LABELS: Record<Accent, string> = {
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
  orange: 'Orange',
  green: 'Green',
  graphite: 'Graphite',
};

/** Collaborator colors, indexed by the user's avatarColor (0–7). White label text on each. */
export const presence = [
  '#0A6FD1',
  '#C2255C',
  '#1B7D44',
  '#8B40CF',
  '#B05300',
  '#0B7A84',
  '#5856D6',
  '#6B7800',
] as const;

export const PRESENCE_NAMES = [
  'Blue',
  'Rose',
  'Green',
  'Violet',
  'Orange',
  'Teal',
  'Indigo',
  'Olive',
] as const;

export const SELECTION_ALPHA: Record<ThemeName, number> = { light: 0.25, dark: 0.35 };

export const radius = { xs: '6px', sm: '10px', md: '14px', lg: '20px' } as const;

export const shadows: Record<ThemeName, { 1: string; 2: string; 3: string }> = {
  light: {
    1: '0 1px 2px rgba(0, 0, 0, 0.04), 0 1px 1px rgba(0, 0, 0, 0.03)',
    2: '0 8px 24px rgba(0, 0, 0, 0.08), 0 2px 6px rgba(0, 0, 0, 0.04), 0 0 0 0.5px rgba(0, 0, 0, 0.04)',
    3: '0 24px 64px rgba(0, 0, 0, 0.14), 0 8px 20px rgba(0, 0, 0, 0.06), 0 0 0 0.5px rgba(0, 0, 0, 0.05)',
  },
  dark: {
    1: '0 1px 2px rgba(0, 0, 0, 0.30)',
    2: '0 8px 24px rgba(0, 0, 0, 0.40), 0 2px 6px rgba(0, 0, 0, 0.30)',
    3: '0 24px 64px rgba(0, 0, 0, 0.55), 0 8px 20px rgba(0, 0, 0, 0.35)',
  },
};

/** [font size px, line height px, letter spacing em] */
export const typeScale = {
  '2xs': [11, 14, 0.01],
  xs: [12, 16, 0],
  sm: [13, 18, -0.003],
  base: [15, 22, -0.009],
  lg: [17, 24, -0.014],
  xl: [22, 28, -0.019],
  '2xl': [28, 34, -0.021],
  '3xl': [40, 46, -0.026],
} as const;

export const fonts = {
  sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter Variable", system-ui, sans-serif',
  mono: '"SF Mono", "JetBrains Mono Variable", ui-monospace, Menlo, Consolas, monospace',
} as const;

export const motion = {
  durFast: 150,
  dur: 250,
  durSlow: 400,
  ease: [0.32, 0.72, 0, 1] as const,
  spring: { type: 'spring', stiffness: 420, damping: 38, mass: 1 } as const,
};

export { ACCENTS };

/**
 * Syntax colors for the Monaco themes (`synclab-light` / `synclab-dark`). A restrained, Xcode-like
 * palette: keywords and types carry the weight, everything else stays close to the text color.
 */
export const syntax: Record<
  ThemeName,
  {
    keyword: string;
    string: string;
    number: string;
    comment: string;
    type: string;
    fn: string;
    preproc: string;
  }
> = {
  light: {
    keyword: '#9B2393',
    string: '#C41A16',
    number: '#1C00CF',
    comment: '#5D6C79',
    type: '#0B4F79',
    fn: '#326D74',
    preproc: '#643820',
  },
  dark: {
    keyword: '#FC5FA3',
    string: '#FC6A5D',
    number: '#D0BF69',
    comment: '#7F8C98',
    type: '#5DD8FF',
    fn: '#67B7A4',
    preproc: '#FD8F3F',
  },
};

/**
 * Whiteboard palette. Shapes store a color name (see BOARD_COLORS in @synclab/shared); each theme
 * maps it to a value that reads well on its canvas. Fills use the same hue at `boardFillAlpha`.
 */
export const boardPalette: Record<
  ThemeName,
  Record<'ink' | 'blue' | 'red' | 'green' | 'orange' | 'purple' | 'gray', string>
> = {
  light: {
    ink: '#1D1D1F',
    blue: '#0A6FD1',
    red: '#C4271F',
    green: '#1C7637',
    orange: '#B05300',
    purple: '#8B40CF',
    gray: '#6E6E73',
  },
  dark: {
    ink: '#F5F5F7',
    blue: '#54ACFF',
    red: '#FF8079',
    green: '#4CD474',
    orange: '#FF9F40',
    purple: '#C291FF',
    gray: '#A1A1A6',
  },
};

export const boardFillAlpha: Record<ThemeName, number> = { light: 0.16, dark: 0.24 };
