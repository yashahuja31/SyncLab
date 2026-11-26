import type { Me } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import { AppShell } from './AppShell';
import { useUi } from './ui-store';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};

class NoopResizeObserver {
  observe(): void {
    /* jsdom has no layout */
  }
  unobserve(): void {
    /* jsdom has no layout */
  }
  disconnect(): void {
    /* jsdom has no layout */
  }
}

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function renderShell() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ element: <AppShell />, children: [{ path: '/rooms', element: <p>rooms page</p> }] }],
    { initialEntries: ['/rooms'] },
  );
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

/** jsdom ignores the md: breakpoint classes, so the sidebar and the phone top bar both render. */
const sidebar = () => within(screen.getByRole('complementary'));
const topBar = () => within(screen.getByRole('banner'));

/** The sidebar's account trigger: the only menu trigger in the sidebar. */
function sidebarAccountButton(): HTMLElement {
  const triggers = sidebar()
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-haspopup') === 'menu');
  expect(triggers).toHaveLength(1);
  const [trigger] = triggers;
  if (!trigger) throw new Error('no account menu trigger in the sidebar');
  return trigger;
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(
    new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  // Radix positions menus with ResizeObserver, which jsdom lacks.
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  useAuth.getState().setSession(ME, 'tok', 900);
  useUi.setState(useUi.getInitialState());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AppShell account menu', () => {
  it('names the sidebar trigger by its visible name and username, not an aria-label (WCAG 2.5.3)', () => {
    renderShell();
    const trigger = sidebarAccountButton();
    expect(trigger.hasAttribute('aria-label')).toBe(false);
    expect(trigger.textContent).toContain('Ada Lovelace');
    expect(trigger.textContent).toContain('@ada');
    // The accessible name must contain the visible label text, in order.
    const name = sidebar().getByRole('button', { name: /Ada Lovelace.*@ada/ });
    expect(name).toBe(trigger);
    expect(sidebar().queryByRole('button', { name: /^Account menu for/ })).toBeNull();
  });

  it('keeps an explicit label on the avatar-only trigger in the compact top bar', () => {
    renderShell();
    const trigger = topBar().getByRole('button', { name: 'Account menu for Ada Lovelace' });
    expect(trigger.getAttribute('aria-label')).toBe('Account menu for Ada Lovelace');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    // Compact mode shows only the avatar, never the username text.
    expect(trigger.textContent).not.toContain('@ada');
    expect(screen.getAllByRole('button', { name: /^Account menu for/ })).toHaveLength(1);
  });

  it.each([
    ['sidebar', () => sidebarAccountButton()],
    ['top bar', () => topBar().getByRole('button', { name: 'Account menu for Ada Lovelace' })],
  ] as const)('opens the account menu from the %s trigger', (_where, trigger) => {
    renderShell();
    fireEvent.keyDown(trigger(), { key: 'Enter' });
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('ada@example.test')).toBeTruthy();
    const items = within(menu).getAllByRole('menuitem');
    expect(items).toHaveLength(3);
    // Each item may end with its shortcut keys, so match the label at the start.
    expect(items[0]?.textContent).toMatch(/^Settings/);
    expect(items[1]?.textContent).toMatch(/^Keyboard shortcuts/);
    expect(items[2]?.textContent).toBe('Sign out');
  });

  it('opens the shortcut sheet from the menu', () => {
    renderShell();
    fireEvent.keyDown(sidebarAccountButton(), { key: 'Enter' });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Keyboard/ }));
    expect(useUi.getState().dialog).toBe('shortcuts');
  });

  it('renders no account trigger when nobody is signed in', () => {
    useAuth.getState().clear();
    renderShell();
    expect(screen.queryByRole('button', { name: /Account menu for/ })).toBeNull();
    expect(
      sidebar()
        .queryAllByRole('button')
        .filter((b) => b.getAttribute('aria-haspopup') === 'menu'),
    ).toHaveLength(0);
  });
});

describe('AppShell search', () => {
  it('opens the command palette from the sidebar search button and the top-bar icon', () => {
    renderShell();
    fireEvent.click(sidebar().getByRole('button', { name: /^Search/ }));
    expect(useUi.getState().dialog).toBe('palette');

    useUi.setState(useUi.getInitialState());
    fireEvent.click(topBar().getByRole('button', { name: 'Search' }));
    expect(useUi.getState().dialog).toBe('palette');
  });
});
