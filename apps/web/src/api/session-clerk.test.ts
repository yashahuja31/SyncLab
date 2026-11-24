import type { AuthResponse, Me } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from './auth-store';
import { bootstrapSession, logout, setExternalSignOut } from './session';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const CLERK_ME: Me = { ...ME, authProvider: 'clerk' };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const authBody: AuthResponse = { accessToken: 'restored', expiresIn: 900, user: ME };

function setCookie(value: string | null) {
  document.cookie =
    value === null
      ? 'synclab_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
      : `synclab_csrf=${encodeURIComponent(value)}; path=/`;
}

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.setState({
    status: 'unknown',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
    provider: null,
  });
  setCookie(null);
});
afterEach(() => {
  setExternalSignOut(null);
  vi.unstubAllGlobals();
  setCookie(null);
});

describe('bootstrapSession({ waitForClerk: true })', () => {
  it('stays "unknown" without a SyncLab cookie so the Clerk bridge can decide', async () => {
    await bootstrapSession({ waitForClerk: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuth.getState().status).toBe('unknown');
  });

  it('still restores a SyncLab session from the cookie', async () => {
    setCookie('csrf-1');
    fetchMock.mockResolvedValueOnce(json(200, authBody));
    await bootstrapSession({ waitForClerk: true });
    expect(useAuth.getState()).toMatchObject({
      status: 'authenticated',
      provider: 'local',
      accessToken: 'restored',
    });
  });

  it('does not sign out a Clerk session that arrived while the cookie refresh was failing', async () => {
    setCookie('stale');
    fetchMock.mockImplementationOnce(() => {
      // The Clerk bridge finishes first.
      useAuth.getState().setSession(CLERK_ME, 'clerk-session', 86_400, 'clerk');
      return Promise.resolve(json(401, { error: { code: 'invalid_refresh_token', message: 'x' } }));
    });
    await bootstrapSession({ waitForClerk: true });
    expect(useAuth.getState()).toMatchObject({ status: 'authenticated', provider: 'clerk' });
  });

  it('becomes anonymous when the cookie refresh fails and nothing else signed in', async () => {
    setCookie('stale');
    fetchMock.mockResolvedValueOnce(
      json(401, { error: { code: 'invalid_refresh_token', message: 'x' } }),
    );
    await bootstrapSession({ waitForClerk: true });
    expect(useAuth.getState().status).toBe('anonymous');
  });
});

describe('logout with an external (Clerk) sign-out', () => {
  it('signs out of Clerk instead of calling the SyncLab logout endpoint', async () => {
    const signOut = vi.fn(() => Promise.resolve());
    setExternalSignOut(signOut);
    useAuth.getState().setSession(CLERK_ME, 'clerk-session', 86_400, 'clerk');
    await logout();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuth.getState()).toMatchObject({ status: 'anonymous', provider: null });
  });

  it('clears the session even when Clerk sign-out fails', async () => {
    setExternalSignOut(() => Promise.reject(new Error('clerk down')));
    useAuth.getState().setSession(CLERK_ME, 'clerk-session', 86_400, 'clerk');
    await expect(logout()).rejects.toThrow('clerk down');
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('uses the SyncLab endpoint for a local session even when Clerk is wired up', async () => {
    const signOut = vi.fn(() => Promise.resolve());
    setExternalSignOut(signOut);
    useAuth.getState().setSession(ME, 'tok', 900);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await logout();
    expect(signOut).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/logout');
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('falls back to the SyncLab endpoint for a clerk session when no sign-out is registered', async () => {
    useAuth.getState().setSession(CLERK_ME, 'clerk-session', 86_400, 'clerk');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await logout();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/logout');
    expect(useAuth.getState().status).toBe('anonymous');
  });
});
