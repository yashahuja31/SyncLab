import type { AuthResponse, Me } from '@synclab/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../api/auth-store';
import { TooltipProvider } from '../../components/ui/Tooltip';
import Login from './Login';
import Register from './Register';

// Clerk is "configured" for this file; its components are replaced by markers.
vi.mock('../../lib/clerk-env', () => ({ clerkEnabled: true, CLERK_PUBLISHABLE_KEY: 'pk_test_x' }));
vi.mock('./ClerkPanels', () => ({
  ClerkSignInPanel: ({ next }: { next: string }) => <p data-testid="clerk-sign-in">{next}</p>,
  ClerkSignUpPanel: ({ next }: { next: string }) => <p data-testid="clerk-sign-up">{next}</p>,
}));

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <Login /> },
      { path: '/register', element: <Register /> },
      { path: '*', element: <Where /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <TooltipProvider>
      <RouterProvider router={router} />
    </TooltipProvider>,
  );
  return router;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.setState({
    status: 'anonymous',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
    provider: null,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Login with Clerk enabled', () => {
  it('shows the Clerk panel with the redirect target and offers the SyncLab form', async () => {
    const router = renderAt('/login?next=%2Frooms%2Fabc');
    expect((await screen.findByTestId('clerk-sign-in')).textContent).toBe('/rooms/abc');
    expect(screen.queryByLabelText('Password')).toBeNull();
    const toggle = screen.getByRole('link', { name: 'Use a SyncLab account (demo accounts)' });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(router.state.location.search).toBe('?next=%2Frooms%2Fabc&local=1');
    });
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.queryByTestId('clerk-sign-in')).toBeNull();
  });

  it('with ?local=1 shows the SyncLab form, signs in, and links back to Clerk', async () => {
    const router = renderAt('/login?local=1&next=%2Frooms');
    const back = screen.getByRole('link', { name: 'Sign in with Clerk instead' });
    expect(back.getAttribute('href')).toBe('/login?next=%2Frooms');
    fireEvent.change(screen.getByLabelText('Username or email'), { target: { value: 'ada' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw-pw-pw' } });
    fetchMock.mockResolvedValueOnce(
      json(200, { accessToken: 'tok', expiresIn: 900, user: ME } satisfies AuthResponse),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/rooms');
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/login');
    expect(useAuth.getState().provider).toBe('local');
  });
});

describe('Register with Clerk enabled', () => {
  it('shows the Clerk sign-up panel and a link to the SyncLab form', async () => {
    renderAt('/register');
    expect((await screen.findByTestId('clerk-sign-up')).textContent).toBe('/rooms');
    expect(screen.queryByLabelText('Username')).toBeNull();
    const toggle = screen.getByRole('link', { name: 'Create a SyncLab account without Clerk' });
    expect(toggle.getAttribute('href')).toBe('/register?local=1');
  });

  it('with ?local=1 shows the SyncLab form and links back to Clerk', () => {
    renderAt('/register?local=1');
    expect(screen.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(screen.queryByTestId('clerk-sign-up')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Sign up with Clerk instead' }).getAttribute('href'),
    ).toBe('/register');
  });
});
