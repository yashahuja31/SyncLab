import { ACCENTS } from '@synclab/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ACCENT_LABELS } from '../../design/tokens';
import { APPEARANCE_KEY, useAppearance } from '../../theme/appearance';
import { LogoMark, Logo } from '../brand/Logo';
import { TooltipProvider } from '../ui/Tooltip';
import { AccentPicker, ThemeSegmented } from './AppearanceControls';
import { ThemeToggleButton } from './ThemeToggleButton';

afterEach(cleanup);

beforeEach(() => {
  localStorage.clear();
  useAppearance.getState().setTheme('light');
  useAppearance.getState().setAccent('blue');
});

const stored = () => JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? '{}') as unknown;

describe('ThemeToggleButton', () => {
  it('cycles light -> dark -> system -> light and describes the next step', () => {
    render(
      <TooltipProvider>
        <ThemeToggleButton />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Theme: light. Switch to dark' }));
    expect(useAppearance.getState().theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'Theme: dark. Switch to system' }));
    expect(useAppearance.getState().theme).toBe('system');

    fireEvent.click(screen.getByRole('button', { name: 'Theme: system. Switch to light' }));
    expect(useAppearance.getState().theme).toBe('light');
    expect(stored()).toEqual({ theme: 'light', accent: 'blue' });
  });
});

describe('ThemeSegmented', () => {
  it('is a labelled group reflecting and changing the theme', () => {
    render(<ThemeSegmented />);
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    expect(group).not.toBeNull();
    const light = screen.getByRole('radio', { name: /Light/ });
    const dark = screen.getByRole('radio', { name: /Dark/ });
    expect(light.getAttribute('aria-checked')).toBe('true');
    expect(dark.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(dark);
    expect(useAppearance.getState().theme).toBe('dark');
    expect(screen.getByRole('radio', { name: /Dark/ }).getAttribute('aria-checked')).toBe('true');
    expect(stored()).toEqual({ theme: 'dark', accent: 'blue' });
  });

  it('ignores clicks on the already selected segment (no deselect to empty)', () => {
    render(<ThemeSegmented />);
    fireEvent.click(screen.getByRole('radio', { name: /Light/ }));
    expect(useAppearance.getState().theme).toBe('light');
  });
});

describe('AccentPicker', () => {
  it('offers every accent as a labelled radio', () => {
    render(<AccentPicker />);
    expect(screen.getByRole('radiogroup', { name: 'Accent color' })).not.toBeNull();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(
      ACCENTS.map((a) => ACCENT_LABELS[a]),
    );
    expect(
      screen.getByRole('radio', { name: ACCENT_LABELS.blue }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('applies and persists the chosen accent', () => {
    render(<AccentPicker />);
    fireEvent.click(screen.getByRole('radio', { name: ACCENT_LABELS.green }));
    expect(useAppearance.getState().accent).toBe('green');
    expect(document.documentElement.dataset.accent).toBe('green');
    expect(stored()).toEqual({ theme: 'light', accent: 'green' });
    expect(
      screen.getByRole('radio', { name: ACCENT_LABELS.green }).getAttribute('aria-checked'),
    ).toBe('true');
  });
});

describe('Logo', () => {
  it('names the outlined wordmark and hides the decorative mark', () => {
    const { container } = render(<Logo />);
    // The supplied lockup draws "SyncLab" as outlined paths, so it is exposed as a named image.
    expect(screen.getByRole('img', { name: 'SyncLab' }).tagName.toLowerCase()).toBe('svg');
    const [mark] = container.querySelectorAll('svg');
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
    expect(mark?.querySelectorAll('path')).toHaveLength(4);
  });

  it('places the mark on the app-icon tile when asked', () => {
    const { container } = render(<LogoMark size={32} tile />);
    expect(container.querySelector('svg rect')).not.toBeNull();
  });

  it('draws the mark without the tile by default', () => {
    const { container } = render(<LogoMark size={32} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('32');
    expect(svg?.querySelector('rect')).toBeNull();
  });
});
