import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, withAlpha } from './color.js';
import { buildTokensCss } from './tokens-css.js';
import { ACCENTS, accents, presence, SOFT_ALPHA, themes, type ThemeName } from './tokens.js';

const AA = 4.5;
const UI = 3;
const THEMES: ThemeName[] = ['light', 'dark'];

describe('generated tokens.css', () => {
  it('is up to date with tokens.ts (run `npm run tokens -w @synclab/web`)', () => {
    const file = readFileSync(resolve(import.meta.dirname, '../styles/tokens.css'), 'utf8');
    expect(file.replace(/\r\n/g, '\n').trim()).toBe(buildTokensCss().trim());
  });
});

describe.each(THEMES)('%s theme contrast (WCAG AA)', (name) => {
  const t = themes[name];
  const surfaces = [t.canvas, t.surface, t['surface-2']];

  it('primary and secondary text pass on every surface', () => {
    for (const bg of surfaces) {
      expect(contrast(t.fg, bg), `fg on ${bg}`).toBeGreaterThanOrEqual(AA);
      expect(contrast(t['fg-secondary'], bg), `fg-secondary on ${bg}`).toBeGreaterThanOrEqual(AA);
    }
    expect(contrast(t.fg, t['surface-3'])).toBeGreaterThanOrEqual(AA);
  });

  it('tertiary color is usable for icons (3:1)', () => {
    for (const bg of surfaces)
      expect(contrast(t['fg-tertiary'], bg), bg).toBeGreaterThanOrEqual(UI);
  });

  it('semantic colors pass as text on surfaces and on their soft backgrounds', () => {
    for (const key of ['success', 'warning', 'danger', 'info'] as const) {
      for (const bg of surfaces) {
        expect(contrast(t[key], bg), `${key} on ${bg}`).toBeGreaterThanOrEqual(AA);
        const soft = withAlpha(t[key], SOFT_ALPHA[name]);
        expect(
          contrast(t[key], soft, bg),
          `${key} on ${key}-soft over ${bg}`,
        ).toBeGreaterThanOrEqual(AA);
      }
    }
    expect(contrast(t['on-fill'], t['danger-fill'])).toBeGreaterThanOrEqual(AA);
  });

  it.each([...ACCENTS])('accent %s passes for filled buttons, text and focus rings', (accent) => {
    const a = accents[accent];
    expect(contrast('#FFFFFF', a.fill), 'white on fill').toBeGreaterThanOrEqual(AA);
    for (const bg of surfaces) {
      expect(contrast(a.text[name], bg), `text on ${bg}`).toBeGreaterThanOrEqual(AA);
      const soft = withAlpha(a.text[name], SOFT_ALPHA[name]);
      expect(contrast(a.text[name], soft, bg), `text on soft over ${bg}`).toBeGreaterThanOrEqual(
        AA,
      );
      expect(contrast(t.fg, soft, bg), `fg on soft over ${bg}`).toBeGreaterThanOrEqual(AA);
    }
  });

  it('presence colors are visible against the canvas and surface', () => {
    for (const c of presence) {
      expect(contrast(c, t.canvas), `${c} on canvas`).toBeGreaterThanOrEqual(UI);
      expect(contrast(c, t.surface), `${c} on surface`).toBeGreaterThanOrEqual(UI);
    }
  });
});

describe('presence colors', () => {
  it('carry white label text at AA', () => {
    for (const c of presence) expect(contrast('#FFFFFF', c), c).toBeGreaterThanOrEqual(AA);
  });

  it('are all distinct', () => {
    expect(new Set(presence).size).toBe(8);
  });
});

describe('contrast()', () => {
  it('matches known reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeCloseTo(4.48, 1);
    expect(contrast('rgba(0, 0, 0, 0.5)', '#FFFFFF')).toBeGreaterThan(3.5);
  });
});
