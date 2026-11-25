import type { AuthResponse, Me } from '@synclab/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../api/auth-store';
import { TooltipProvider } from '../../components/ui/Tooltip';
import Login from './Login';
import Register from './Register';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'newbie',
  displayName: 'New Person',
  avatarColor: 3,
  email: 'newbie@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const authBody: AuthResponse = { accessToken: 'tok', expiresIn: 900, user: ME };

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

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) => {
  fireEvent.change(input(label), { target: { value } });
};
/** The error text linked to a control through aria-describedby. */
const describedText = (el: HTMLElement) => {
  const id = el.getAttribute('aria-describedby');
  return id ? document.getElementById(id)?.textContent : undefined;
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.setState({
    status: 'anonymous',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Login page', () => {
  it('names the page in the browser tab', () => {
    document.title = 'Old page · SyncLab';
    renderAt('/login');
    expect(document.title).toBe('Sign in · SyncLab');
    cleanup();
    renderAt('/register');
    expect(document.title).toBe('Create account · SyncLab');
  });

  it('shows inline errors for empty fields without calling the API', () => {
    renderAt('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(describedText(input('Username or email'))).toBe('Enter your username or email.');
    expect(describedText(input('Password'))).toBe('Enter your password.');
    expect(input('Password').getAttribute('aria-invalid')).toBe('true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('clears a field error once the user types in that field', () => {
    renderAt('/login');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    type('Username or email', 'ada');
    expect(describedText(input('Username or email'))).toBeUndefined();
    expect(describedText(input('Password'))).toBe('Enter your password.');
  });

  it('explains why the user was signed out', () => {
    renderAt('/login?reason=expired');
    expect(
      screen.getByText('Your session ended. Sign in again to pick up where you left off.'),
    ).toBeTruthy();
  });

  it('shows the server message when the credentials are wrong', async () => {
    fetchMock.mockResolvedValueOnce(
      json(401, {
        error: { code: 'invalid_credentials', message: 'That username or password is wrong.' },
      }),
    );
    renderAt('/login');
    type('Username or email', 'someone');
    type('Password', 'not-the-password');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('That username or password is wrong.')).toBeTruthy();
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('signs in with a normalised identifier and goes to the safe next path', async () => {
    fetchMock.mockResolvedValueOnce(json(200, authBody));
    const router = renderAt(`/login?next=${encodeURIComponent('/rooms/r1')}`);
    type('Username or email', '  Someone@Example.Test ');
    type('Password', 'pw');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/rooms/r1');
    });
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1].body as string) as unknown;
    expect(body).toEqual({ identifier: 'someone@example.test', password: 'pw' });
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it('ignores an unsafe next and goes to /rooms', async () => {
    fetchMock.mockResolvedValueOnce(json(200, authBody));
    const router = renderAt(`/login?next=${encodeURIComponent('//evil.example')}`);
    type('Username or email', 'someone');
    type('Password', 'pw');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/rooms');
    });
  });

  it('keeps next on the link to the sign-up page', () => {
    renderAt(`/login?next=${encodeURIComponent('/join/abc')}`);
    const link = screen.getByRole('link', { name: 'Create an account' });
    expect(link.getAttribute('href')).toBe(`/register?next=${encodeURIComponent('/join/abc')}`);
  });
});

describe('Register page', () => {
  const fillValid = () => {
    type('Username', 'newbie');
    type('Email', 'newbie@example.test');
    type('Password', 'violet otter harbor 9142');
  };

  it('validates on the client without calling the API', () => {
    renderAt('/register');
    type('Username', 'A');
    type('Email', 'not-an-email');
    type('Password', 'short');
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(describedText(input('Username'))).toMatch(/lowercase letters/);
    expect(describedText(input('Email'))).toBe('Enter a valid email address.');
    expect(describedText(input('Password'))).toMatch(/at least/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps username_taken to the username field', async () => {
    fetchMock.mockResolvedValueOnce(
      json(409, { error: { code: 'username_taken', message: 'That username is taken.' } }),
    );
    renderAt('/register');
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(describedText(input('Username'))).toBe('That username is taken.');
    });
    expect(input('Username').getAttribute('aria-invalid')).toBe('true');
    expect(describedText(input('Email'))).toBeUndefined();
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('maps email_taken to the email field', async () => {
    fetchMock.mockResolvedValueOnce(
      json(409, { error: { code: 'email_taken', message: 'That email already has an account.' } }),
    );
    renderAt('/register');
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(describedText(input('Email'))).toBe('That email already has an account.');
    });
  });

  it('shows server validation details next to their fields', async () => {
    fetchMock.mockResolvedValueOnce(
      json(400, {
        error: {
          code: 'validation_failed',
          message: 'Check the fields.',
          details: [{ path: 'password', message: 'This password is too easy to guess.' }],
        },
      }),
    );
    renderAt('/register');
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(describedText(input('Password'))).toBe('This password is too easy to guess.');
    });
  });

  it('shows other server errors as a banner', async () => {
    fetchMock.mockResolvedValueOnce(
      json(429, { error: { code: 'rate_limited', message: 'Too many attempts.' } }),
    );
    renderAt('/register');
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Too many attempts.')).toBeTruthy();
  });

  it('creates the account, omitting an empty display name, and goes to /rooms', async () => {
    fetchMock.mockResolvedValueOnce(json(201, authBody));
    const router = renderAt('/register');
    type('Your name', '   ');
    fillValid();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/rooms');
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/auth/register');
    expect(JSON.parse(init.body as string)).toEqual({
      username: 'newbie',
      email: 'newbie@example.test',
      password: 'violet otter harbor 9142',
    });
    expect(useAuth.getState().status).toBe('authenticated');
  });
});
