import { beforeEach, describe, expect, it } from 'vitest';
import { APPEARANCE_KEY, resolveTheme, useAppearance } from '../theme/appearance';
import { cx } from './cx';
import { initials, presenceVar } from './presence';
import { toast, useToasts } from './toast';

describe('cx', () => {
  it('joins truthy class names', () => {
    expect(cx('a', false, null, undefined, 'b')).toBe('a b');
  });
});

describe('presence helpers', () => {
  it('builds initials from display names', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('grace')).toBe('G');
    expect(initials('  Edsger  W.  Dijkstra ')).toBe('ED');
    expect(initials('')).toBe('?');
    expect(initials('Ada Lovelace (you)')).toBe('AL');
    expect(initials('Élodie (you)')).toBe('É');
  });

  it('wraps presence color indexes into the eight tokens', () => {
    expect(presenceVar(3)).toBe('var(--presence-3)');
    expect(presenceVar(9)).toBe('var(--presence-1)');
    expect(presenceVar(-1)).toBe('var(--presence-7)');
  });
});

describe('toasts', () => {
  beforeEach(() => {
    useToasts.setState({ items: [] });
  });

  it('keeps at most three and can dismiss them', () => {
    for (const t of ['one', 'two', 'three', 'four']) toast(t);
    const items = useToasts.getState().items;
    expect(items.map((i) => i.title)).toEqual(['two', 'three', 'four']);
    expect(items.every((i) => i.tone === 'neutral')).toBe(true);
    const first = items[0];
    if (!first) throw new Error('missing toast');
    useToasts.getState().dismiss(first.id);
    expect(useToasts.getState().items).toHaveLength(2);
  });
});

describe('appearance', () => {
  it('resolves the system preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('applies and persists theme and accent', () => {
    useAppearance.getState().setTheme('dark');
    useAppearance.getState().setAccent('green');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.accent).toBe('green');
    expect(JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? '{}')).toEqual({
      theme: 'dark',
      accent: 'green',
    });
    expect(useAppearance.getState().resolved).toBe('dark');
  });
});
