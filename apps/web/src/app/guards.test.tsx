import type { Me } from '@synclab/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAuth } from '../api/auth-store';
import { RedirectIfAuthed, RequireAuth } from './guards';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};

function Where({ name }: { name: string }) {
  const loc = useLocation();
  return <p data-testid="where">{`${name} ${loc.pathname}${loc.search}`}</p>;
}

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <RequireAuth />,
        children: [
          { path: '/rooms', element: <Where name="rooms" /> },
          { path: '/rooms/:id', element: <Where name="room" /> },
          { path: '/settings', element: <Where name="settings" /> },
        ],
      },
      {
        element: <RedirectIfAuthed />,
        children: [
          { path: '/login', element: <Where name="login" /> },
          { path: '/register', element: <Where name="register" /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  useAuth.setState({
    status: 'unknown',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
  });
});
afterEach(cleanup);

describe('RequireAuth', () => {
  it('shows a loading spinner while the session is unknown', () => {
    renderAt('/rooms');
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
  });

  it('renders the route for a signed-in user', () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    renderAt('/rooms/abc');
    expect(where()).toBe('room /rooms/abc');
  });

  it('sends anonymous visitors to /login with an encoded next', () => {
    useAuth.getState().clear();
    renderAt('/rooms/abc?tab=board');
    expect(where()).toBe(`login /login?next=${encodeURIComponent('/rooms/abc?tab=board')}`);
  });

  it('adds the sign-out reason to the redirect', () => {
    useAuth.getState().clear('expired');
    renderAt('/settings');
    expect(where()).toBe('login /login?next=%2Fsettings&reason=expired');
  });

  it('redirects when the session ends while the page is open', () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    renderAt('/rooms');
    expect(where()).toBe('rooms /rooms');
    act(() => {
      useAuth.getState().clear('deleted');
    });
    expect(where()).toBe('login /login?next=%2Frooms&reason=deleted');
  });

  it('replaces the history entry so Back does not loop through the guard', () => {
    useAuth.getState().clear();
    const router = renderAt('/settings');
    expect(router.state.historyAction).toBe('REPLACE');
  });
});

describe('RedirectIfAuthed', () => {
  it('shows a spinner while the session is unknown', () => {
    renderAt('/login');
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
  });

  it('renders the sign-in page for anonymous visitors', () => {
    useAuth.getState().clear();
    renderAt('/login?next=%2Fsettings');
    expect(where()).toBe('login /login?next=%2Fsettings');
  });

  it('sends a signed-in user to /rooms by default', () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    renderAt('/register');
    expect(where()).toBe('rooms /rooms');
  });

  it('sends a signed-in user to a safe next path', () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    renderAt(`/login?next=${encodeURIComponent('/rooms/r1?x=1')}`);
    expect(where()).toBe('room /rooms/r1?x=1');
  });

  it.each(['//evil.example/rooms', '/\\evil.example', 'https://evil.example'])(
    'ignores an unsafe next (%s) and goes to /rooms',
    (next) => {
      useAuth.getState().setSession(ME, 'tok', 900);
      renderAt(`/login?next=${encodeURIComponent(next)}`);
      expect(where()).toBe('rooms /rooms');
    },
  );

  it('round-trips: a guarded URL survives the sign-in redirect', () => {
    useAuth.getState().clear();
    renderAt('/rooms/r9?tab=code');
    act(() => {
      useAuth.getState().setSession(ME, 'tok', 900);
    });
    expect(where()).toBe('room /rooms/r9?tab=code');
  });
});
