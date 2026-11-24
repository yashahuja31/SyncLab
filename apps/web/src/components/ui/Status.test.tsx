import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Banner,
  ConnectionPill,
  EmptyState,
  Skeleton,
  StatusChip,
  type ConnectionState,
} from './Status';

afterEach(cleanup);

describe('StatusChip', () => {
  it('renders its label with the tone colors', () => {
    render(<StatusChip tone="danger">Time limit exceeded</StatusChip>);
    const chip = screen.getByText('Time limit exceeded');
    expect(chip.className).toContain('text-danger');
    expect(chip.className).toContain('bg-danger-soft');
  });

  it('defaults to neutral without a dot', () => {
    const { container } = render(<StatusChip>Viewer</StatusChip>);
    expect(screen.getByText('Viewer').className).toContain('text-fg-secondary');
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('adds a decorative dot when asked', () => {
    const { container } = render(
      <StatusChip tone="success" dot>
        Success
      </StatusChip>,
    );
    const dot = container.querySelector('[aria-hidden="true"]');
    expect(dot?.className).toContain('bg-success');
    expect(screen.getByText('Success').textContent).toBe('Success');
  });
});

describe('ConnectionPill', () => {
  it.each<[ConnectionState, string, string]>([
    ['connected', 'Live', 'text-success'],
    ['connecting', 'Connecting', 'text-fg-secondary'],
    ['reconnecting', 'Reconnecting', 'text-warning'],
    ['offline', 'Offline', 'text-danger'],
  ])('%s shows "%s" as a polite live status', (state, label, tone) => {
    render(<ConnectionPill state={state} />);
    const pill = screen.getByRole('status');
    expect(pill.textContent).toBe(label);
    expect(pill.getAttribute('aria-live')).toBe('polite');
    expect(pill.className).toContain(tone);
  });

  it('shows a spinner only while (re)connecting', () => {
    const spinnerIn = (state: ConnectionState) => {
      const { container, unmount } = render(<ConnectionPill state={state} />);
      const has = container.querySelector('svg.animate-spin') !== null;
      unmount();
      return has;
    };
    expect(spinnerIn('connecting')).toBe(true);
    expect(spinnerIn('reconnecting')).toBe(true);
    expect(spinnerIn('connected')).toBe(false);
    expect(spinnerIn('offline')).toBe(false);
  });
});

describe('Banner', () => {
  it.each([
    ['danger', 'alert'],
    ['warning', 'alert'],
    ['info', 'status'],
    ['success', 'status'],
  ] as const)('%s banners use role=%s', (tone, role) => {
    render(<Banner tone={tone} title="Heads up" />);
    expect(screen.getByRole(role).textContent).toContain('Heads up');
  });

  it('renders body text and an action', () => {
    render(
      <Banner title="Room is read-only" action={<button type="button">Request access</button>}>
        Ask the owner for editor rights.
      </Banner>,
    );
    expect(screen.getByRole('status').textContent).toContain('Ask the owner for editor rights.');
    expect(screen.getByRole('button', { name: 'Request access' })).not.toBeNull();
  });
});

describe('EmptyState', () => {
  it('renders the icon, title, description and action', () => {
    render(
      <EmptyState
        icon={<svg data-testid="icon" />}
        title="No rooms yet"
        action={<button type="button">Create room</button>}
      >
        Create a room to start coding together.
      </EmptyState>,
    );
    expect(screen.getByTestId('icon')).not.toBeNull();
    expect(screen.getByText('No rooms yet').tagName).toBe('P');
    expect(screen.getByText('Create a room to start coding together.')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Create room' })).not.toBeNull();
  });

  it('omits the description and action when not given', () => {
    const { container } = render(<EmptyState icon={<svg />} title="Nothing here" />);
    expect(container.querySelectorAll('p')).toHaveLength(1);
    expect(container.querySelector('button')).toBeNull();
  });
});

describe('Skeleton', () => {
  it('is hidden from assistive technology', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);
    const el = container.firstElementChild;
    expect(el?.getAttribute('aria-hidden')).toBe('true');
    expect(el?.className).toContain('w-20');
  });
});
