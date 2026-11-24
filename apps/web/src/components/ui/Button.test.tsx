import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { TooltipProvider } from './Tooltip';

afterEach(cleanup);

describe('Button', () => {
  it('defaults to type="button" so it never submits a form by accident', () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => {
      e.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <Button>Cancel</Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Cancel' });
    expect(button.getAttribute('type')).toBe('button');
    fireEvent.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('can be a submit button', () => {
    render(<Button type="submit">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('submit');
  });

  it('shows a spinner while loading, stays enabled and keeps its label', () => {
    render(
      <Button loading icon={<span data-testid="icon" />}>
        Saving
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Saving' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(button.querySelector('svg.animate-spin')).not.toBeNull();
    expect(screen.queryByTestId('icon')).toBeNull();
  });

  it('ignores activation while loading, including keyboard-triggered clicks', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => {
      e.preventDefault();
    });
    const { rerender } = render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading onClick={onClick}>
          Save
        </Button>
      </form>,
    );
    // Enter/Space on a focused button dispatch a click event, which pointer-events-none does not stop.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
    rerender(
      <form onSubmit={onSubmit}>
        <Button type="submit" onClick={onClick}>
          Save
        </Button>
      </form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('has no busy state and renders its icon when not loading', () => {
    render(<Button icon={<span data-testid="icon" />}>Run</Button>);
    const button = screen.getByRole('button', { name: 'Run' });
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(screen.getByTestId('icon')).not.toBeNull();
  });

  it('passes disabled through and blocks clicks', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Delete
      </Button>,
    );
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders the child element with button styling when asChild', () => {
    render(
      <Button asChild variant="primary">
        <a href="/rooms">Rooms</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Rooms' });
    expect(link.getAttribute('href')).toBe('/rooms');
    expect(link.className).toContain('bg-accent');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('merges a custom className', () => {
    render(<Button className="w-full">Wide</Button>);
    const cls = screen.getByRole('button', { name: 'Wide' }).className;
    expect(cls).toContain('w-full');
    expect(cls).toContain('inline-flex');
  });
});

describe('IconButton', () => {
  it('uses the label as its accessible name and forwards clicks', () => {
    const onClick = vi.fn();
    render(
      <TooltipProvider>
        <IconButton label="Copy invite link" onClick={onClick}>
          <svg />
        </IconButton>
      </TooltipProvider>,
    );
    const button = screen.getByRole('button', { name: 'Copy invite link' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('exposes the active state as aria-pressed', () => {
    render(
      <IconButton label="Bold" active tooltip={false}>
        <svg />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Bold' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('renders without a TooltipProvider when tooltip is disabled', () => {
    render(
      <IconButton label="Close" tooltip={false}>
        <svg />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Close' })).not.toBeNull();
  });
});
