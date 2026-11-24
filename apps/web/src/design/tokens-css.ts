import { withAlpha } from './color.js';
import {
  ACCENTS,
  accents,
  fonts,
  motion,
  presence,
  radius,
  SELECTION_ALPHA,
  shadows,
  SOFT_ALPHA,
  themes,
  typeScale,
  type ThemeName,
} from './tokens.js';

const HEADER = `/* Generated from src/design/tokens.ts by \`npm run tokens -w @synclab/web\`. Do not edit. */`;

function themeBlock(name: ThemeName): string[] {
  const t = themes[name];
  const lines = Object.entries(t).map(([k, v]) => `  --${k}: ${v};`);
  for (const key of ['success', 'warning', 'danger', 'info'] as const) {
    lines.push(`  --${key}-soft: ${withAlpha(t[key], SOFT_ALPHA[name])};`);
  }
  presence.forEach((c, i) => {
    lines.push(`  --presence-${String(i)}-selection: ${withAlpha(c, SELECTION_ALPHA[name])};`);
  });
  lines.push(`  --elevation-1: ${shadows[name][1]};`);
  lines.push(`  --elevation-2: ${shadows[name][2]};`);
  lines.push(`  --elevation-3: ${shadows[name][3]};`);
  lines.push(`  color-scheme: ${name};`);
  return lines;
}

function accentBlock(name: ThemeName, accent: (typeof ACCENTS)[number]): string[] {
  const a = accents[accent];
  return [
    `  --accent: ${a.fill};`,
    `  --accent-text: ${a.text[name]};`,
    `  --accent-soft: ${withAlpha(a.text[name], SOFT_ALPHA[name])};`,
    `  --focus-ring: ${a.text[name]};`,
  ];
}

/** Build the full tokens stylesheet: theme variables, accents and the Tailwind theme mapping. */
export function buildTokensCss(): string {
  const out: string[] = [HEADER, ''];

  out.push(':root,', ":root[data-theme='light'] {", ...themeBlock('light'), '}', '');
  out.push(":root[data-theme='dark'] {", ...themeBlock('dark'), '}', '');
  out.push('@media (prefers-color-scheme: dark) {', '  :root:not([data-theme]) {');
  out.push(...themeBlock('dark').map((l) => `  ${l}`), '  }', '}', '');

  out.push(':root {');
  presence.forEach((c, i) => out.push(`  --presence-${String(i)}: ${c};`));
  out.push(
    `  --dur-fast: ${String(motion.durFast)}ms;`,
    `  --dur: ${String(motion.dur)}ms;`,
    `  --dur-slow: ${String(motion.durSlow)}ms;`,
    `  --ease: cubic-bezier(${motion.ease.join(', ')});`,
  );
  out.push('}', '');

  // Light accents first, then dark ones: equal-specificity dark rules must come later to win.
  for (const accent of ACCENTS) {
    const sel =
      accent === 'blue' ? `:root, :root[data-accent='blue']` : `:root[data-accent='${accent}']`;
    out.push(`${sel} {`, ...accentBlock('light', accent), '}');
  }
  for (const accent of ACCENTS) {
    const sel =
      accent === 'blue'
        ? `:root[data-theme='dark']`
        : `:root[data-theme='dark'][data-accent='${accent}']`;
    out.push(`${sel} {`, ...accentBlock('dark', accent), '}');
  }
  out.push('');

  // Tailwind v4 theme: reset defaults so only token utilities exist, then map tokens.
  out.push('@theme inline {');
  out.push(
    '  --color-*: initial;',
    '  --radius-*: initial;',
    '  --shadow-*: initial;',
    '  --text-*: initial;',
  );
  out.push('  --font-*: initial;', '  --font-weight-*: initial;');
  out.push(
    '  --color-transparent: transparent;',
    '  --color-current: currentColor;',
    '  --color-white: #ffffff;',
  );
  const colorKeys = [
    ...Object.keys(themes.light),
    'success-soft',
    'warning-soft',
    'danger-soft',
    'info-soft',
    'accent',
    'accent-text',
    'accent-soft',
    'focus-ring',
  ];
  for (const k of colorKeys) out.push(`  --color-${k}: var(--${k});`);
  presence.forEach((_, i) => {
    out.push(`  --color-presence-${String(i)}: var(--presence-${String(i)});`);
  });
  for (const [k, v] of Object.entries(radius)) out.push(`  --radius-${k}: ${v};`);
  out.push(
    '  --shadow-1: var(--elevation-1);',
    '  --shadow-2: var(--elevation-2);',
    '  --shadow-3: var(--elevation-3);',
  );
  for (const [k, [size, lh, track]] of Object.entries(typeScale)) {
    out.push(`  --text-${k}: ${String(size)}px;`);
    out.push(`  --text-${k}--line-height: ${String(lh)}px;`);
    out.push(`  --text-${k}--letter-spacing: ${String(track)}em;`);
  }
  out.push(`  --font-sans: ${fonts.sans};`, `  --font-mono: ${fonts.mono};`);
  out.push(
    '  --font-weight-normal: 400;',
    '  --font-weight-medium: 500;',
    '  --font-weight-semibold: 600;',
  );
  out.push('  --ease-standard: var(--ease);');
  out.push('}', '');
  return out.join('\n');
}
