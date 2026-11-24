import { describe, expect, it } from 'vitest';
import { withAlpha } from './color';
import { buildTokensCss } from './tokens-css';
import type { Accent } from '@synclab/shared';
import { ACCENTS, accents, presence, SOFT_ALPHA, themes } from './tokens';

const css = buildTokensCss();
const lines = css.split('\n');

const lightAccentSelector = (a: Accent) =>
  a === 'blue' ? `:root, :root[data-accent='blue']` : `:root[data-accent='${a}']`;
const darkAccentSelector = (a: Accent) =>
  a === 'blue' ? `:root[data-theme='dark']` : `:root[data-theme='dark'][data-accent='${a}']`;

/** Declarations inside the rule that opens at line `start`. */
function ruleBody(start: number): string[] {
  const end = lines.indexOf('}', start);
  return lines.slice(start + 1, end).map((l) => l.trim());
}

/** Line index of the accent rule. The dark blue selector also opens the dark theme block, so use the last match. */
const lightAccentLine = (a: Accent) => lines.indexOf(`${lightAccentSelector(a)} {`);
const darkAccentLine = (a: Accent) => lines.lastIndexOf(`${darkAccentSelector(a)} {`);

describe('buildTokensCss', () => {
  it('starts with the do-not-edit header', () => {
    expect(lines[0]).toMatch(/^\/\* Generated from src\/design\/tokens\.ts .*Do not edit\. \*\/$/);
  });

  it('is deterministic', () => {
    expect(buildTokensCss()).toBe(css);
  });

  it('defines the light theme on :root and the dark theme on [data-theme=dark]', () => {
    const lightStart = lines.indexOf(":root[data-theme='light'] {");
    expect(lightStart).toBeGreaterThan(0);
    expect(lines[lightStart - 1]).toBe(':root,');
    const light = ruleBody(lightStart);
    expect(light).toContain(`--canvas: ${themes.light.canvas};`);
    expect(light).toContain('color-scheme: light;');

    const dark = ruleBody(lines.indexOf(":root[data-theme='dark'] {"));
    expect(dark).toContain(`--canvas: ${themes.dark.canvas};`);
    expect(dark).toContain('color-scheme: dark;');
    expect(dark).toContain(`--danger-soft: ${withAlpha(themes.dark.danger, SOFT_ALPHA.dark)};`);
  });

  it('falls back to the OS dark preference only when no data-theme is set', () => {
    const media = lines.indexOf('@media (prefers-color-scheme: dark) {');
    expect(media).toBeGreaterThan(-1);
    expect(lines[media + 1]).toBe('  :root:not([data-theme]) {');
    const body = lines.slice(media + 2, lines.indexOf('  }', media)).map((l) => l.trim());
    expect(body).toContain(`--canvas: ${themes.dark.canvas};`);
    expect(body).toContain('color-scheme: dark;');
  });

  it('defines all eight presence colors, their selection tints and Tailwind mappings', () => {
    expect(presence).toHaveLength(8);
    presence.forEach((c, i) => {
      expect(css).toContain(`  --presence-${String(i)}: ${c};`);
      expect(css).toContain(`  --presence-${String(i)}-selection: `);
      expect(css).toContain(`  --color-presence-${String(i)}: var(--presence-${String(i)});`);
    });
  });

  it('puts every dark accent rule after every light accent rule (equal specificity, later wins)', () => {
    const light = ACCENTS.map(lightAccentLine);
    const dark = ACCENTS.map(darkAccentLine);
    for (const i of [...light, ...dark]) expect(i).toBeGreaterThan(-1);
    // The dark blue accent rule must be a separate rule from the dark theme block.
    expect(darkAccentLine('blue')).toBeGreaterThan(lines.indexOf(":root[data-theme='dark'] {"));
    expect(Math.min(...dark)).toBeGreaterThan(Math.max(...light));
  });

  it.each([...ACCENTS])('accent %s uses its fill and the theme-specific text color', (a) => {
    expect(ruleBody(lightAccentLine(a))).toEqual([
      `--accent: ${accents[a].fill};`,
      `--accent-text: ${accents[a].text.light};`,
      `--accent-soft: ${withAlpha(accents[a].text.light, SOFT_ALPHA.light)};`,
      `--focus-ring: ${accents[a].text.light};`,
    ]);
    expect(ruleBody(darkAccentLine(a))).toEqual([
      `--accent: ${accents[a].fill};`,
      `--accent-text: ${accents[a].text.dark};`,
      `--accent-soft: ${withAlpha(accents[a].text.dark, SOFT_ALPHA.dark)};`,
      `--focus-ring: ${accents[a].text.dark};`,
    ]);
  });

  describe('@theme block', () => {
    const start = lines.indexOf('@theme inline {');
    const body = ruleBody(start);

    it('exists after all accent rules', () => {
      expect(start).toBeGreaterThan(Math.max(...ACCENTS.map(darkAccentLine)));
    });

    it('resets the default Tailwind palettes before mapping tokens', () => {
      const resets = [
        '--color-*: initial;',
        '--radius-*: initial;',
        '--shadow-*: initial;',
        '--text-*: initial;',
        '--font-*: initial;',
        '--font-weight-*: initial;',
      ];
      for (const r of resets) expect(body).toContain(r);
      const lastReset = Math.max(...resets.map((r) => body.indexOf(r)));
      const firstMapping = body.findIndex((l) => l.startsWith('--color-') && !l.includes('*'));
      expect(firstMapping).toBeGreaterThan(lastReset);
    });

    it('maps every theme color and accent variable to a Tailwind color', () => {
      for (const k of [...Object.keys(themes.light), 'accent', 'accent-text', 'focus-ring']) {
        expect(body).toContain(`--color-${k}: var(--${k});`);
      }
    });

    it('only references variables that are defined in the stylesheet', () => {
      const declared = (l: string) => /^\s*(--[\w-]+):/.exec(l)?.[1];
      const defined = new Set(lines.map(declared).filter((v): v is string => v !== undefined));
      const used = body.flatMap((l) => [...l.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]!));
      expect(used.length).toBeGreaterThan(0);
      for (const v of used) expect(defined.has(v), v).toBe(true);
    });
  });
});
