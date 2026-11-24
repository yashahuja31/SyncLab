import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfflineBanner } from './OfflineBanner';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setOnline(value: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

describe('OfflineBanner', () => {
  it('renders nothing while online', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { container } = render(<OfflineBanner />);
    expect(container.innerHTML).toBe('');
  });

  it('appears when the browser goes offline and disappears when it returns', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    render(<OfflineBanner />);
    setOnline(false);
    expect(screen.getByRole('status').textContent).toMatch(/You are offline/);
    setOnline(true);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
