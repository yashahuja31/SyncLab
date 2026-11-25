import type { Me } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import Settings from './Settings';

vi.mock('../lib/clerk-env', () => ({ clerkEnabled: true, CLERK_PUBLISHABLE_KEY: 'pk_test_x' }));
vi.mock('./settings/ClerkSecuritySection', () => ({
  default: () => <h2>Sign-in and security</h2>,
}));

const LOCAL: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const CLERK: Me = { ...LOCAL, authProvider: 'clerk' };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function renderAccount(user: Me) {
  useAuth.getState().setSession(user, 'tok', 900, user.authProvider);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <Settings /> },
      { path: '/', element: <p>home</p> },
    ],
    { initialEntries: ['/settings?tab=account'] },
  );
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return router;
}

async function openDelete() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete account…' }));
  return screen.findByRole('alertdialog');
}
const confirmDelete = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
};

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  // Radix measures elements with ResizeObserver, which jsdom lacks.
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Settings account tab: Clerk accounts', () => {
  it('replaces the password form with the Clerk security section', async () => {
    renderAccount(CLERK);
    expect(await screen.findByRole('heading', { name: 'Sign-in and security' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull();
    expect(screen.queryByLabelText('Current password')).toBeNull();
  });

  it('deletes the account without asking for a password', async () => {
    const router = renderAccount(CLERK);
    const dialog = await openDelete();
    expect(dialog.querySelector('input[type="password"]')).toBeNull();
    fetchMock.mockResolvedValueOnce(json(200, { transferred: 1, deleted: 0 }));
    confirmDelete();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/me');
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body as string)).toEqual({ ownedRooms: 'transfer' });
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('shows the server message in the dialog when deletion fails', async () => {
    renderAccount(CLERK);
    await openDelete();
    fetchMock.mockResolvedValueOnce(
      json(400, { error: { code: 'wrong_password', message: 'That password is incorrect.' } }),
    );
    confirmDelete();
    expect(await screen.findByText('That password is incorrect.')).toBeTruthy();
    expect(useAuth.getState().status).toBe('authenticated');
  });
});

describe('Settings account tab: SyncLab accounts', () => {
  it('keeps the password form even when Clerk is enabled', () => {
    renderAccount(LOCAL);
    expect(screen.getByRole('button', { name: 'Change password' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sign-in and security' })).toBeNull();
  });

  it('requires the password before deleting and sends it', async () => {
    renderAccount(LOCAL);
    await openDelete();
    confirmDelete();
    expect(await screen.findByText('Enter your password to confirm.')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');
    const pw = dialog.querySelector<HTMLInputElement>('input[type="password"]')!;
    fireEvent.change(pw, { target: { value: 'my-long-password' } });
    fetchMock.mockResolvedValueOnce(json(200, { transferred: 0, deleted: 2 }));
    confirmDelete();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body as string)).toEqual({
      password: 'my-long-password',
      ownedRooms: 'transfer',
    });
  });
});

describe('Settings page title', () => {
  it('names the browser tab Settings, replacing the previous page title', () => {
    document.title = 'Rooms · SyncLab';
    renderAccount(LOCAL);
    expect(document.title).toBe('Settings · SyncLab');
  });
});
