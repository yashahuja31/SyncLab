import type { Me } from '@synclab/shared';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { api, setTokenProvider } from '../api/client';
import { logout, setExternalSignOut } from '../api/session';

type ClerkAuthState = {
  isLoaded: boolean;
  isSignedIn: boolean | undefined;
  getToken: (opts?: { skipCache?: boolean }) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const clerk = vi.hoisted(() => ({ state: null as unknown as ClerkAuthState }));
vi.mock('@clerk/react', () => ({ useAuth: () => clerk.state }));

// Imported after the mock is registered.
const { ClerkBridge } = await import('./ClerkBridge');

const CLERK_ME: Me = {
  id: '00000000-0000-4000-8000-0000000000c1',
  username: 'grace',
  displayName: 'Grace Hopper',
  avatarColor: 2,
  email: 'grace@uni.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'clerk',
};
const LOCAL_ME: Me = {
  ...CLERK_ME,
  id: '00000000-0000-4000-8000-0000000000a1',
  username: 'ada',
  authProvider: 'local',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const authHeader = (i: number) =>
  (fetchMock.mock.calls[i]?.[1].headers as Record<string, string> | undefined)?.authorization;

const getToken = vi.fn((opts?: { skipCache?: boolean }) =>
  Promise.resolve(opts?.skipCache ? 'clerk-fresh' : 'clerk-jwt'),
);
const signOut = vi.fn(() => Promise.resolve());

function setClerk(patch: Partial<ClerkAuthState>) {
  clerk.state = { isLoaded: true, isSignedIn: false, getToken, signOut, ...patch };
}

beforeEach(() => {
  fetchMock.mockReset();
  getToken.mockClear();
  signOut.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.setState({
    status: 'unknown',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
    provider: null,
  });
});
afterEach(() => {
  cleanup();
  setTokenProvider(null);
  setExternalSignOut(null);
  vi.unstubAllGlobals();
});

describe('ClerkBridge', () => {
  it('does nothing until Clerk has loaded', () => {
    setClerk({ isLoaded: false, isSignedIn: undefined });
    render(<ClerkBridge />);
    expect(useAuth.getState().status).toBe('unknown');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed in: loads /api/me with the Clerk token and stores a clerk session', async () => {
    setClerk({ isSignedIn: true });
    fetchMock.mockResolvedValueOnce(json(200, CLERK_ME));
    render(<ClerkBridge />);
    await waitFor(() => {
      expect(useAuth.getState().status).toBe('authenticated');
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/me');
    expect(authHeader(0)).toBe('Bearer clerk-jwt');
    const s = useAuth.getState();
    expect(s.provider).toBe('clerk');
    expect(s.user?.id).toBe(CLERK_ME.id);
    // The stored token is only a placeholder; later requests ask Clerk again.
    expect(s.accessToken).not.toBe('clerk-jwt');
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await api('/api/rooms');
    expect(authHeader(1)).toBe('Bearer clerk-jwt');
  });

  it('asks Clerk for a fresh token (skipCache) when the API rejects the cached one', async () => {
    setClerk({ isSignedIn: true });
    fetchMock
      .mockResolvedValueOnce(json(401, { error: { code: 'token_expired', message: 'x' } }))
      .mockResolvedValueOnce(json(200, CLERK_ME));
    render(<ClerkBridge />);
    await waitFor(() => {
      expect(useAuth.getState().status).toBe('authenticated');
    });
    expect(getToken).toHaveBeenLastCalledWith({ skipCache: true });
    expect(authHeader(1)).toBe('Bearer clerk-fresh');
  });

  it('signs out with reason "expired" when /api/me rejects even a fresh Clerk token', async () => {
    setClerk({ isSignedIn: true });
    fetchMock.mockResolvedValue(json(401, { error: { code: 'invalid_token', message: 'x' } }));
    render(<ClerkBridge />);
    await waitFor(() => {
      expect(useAuth.getState().status).toBe('anonymous');
    });
    expect(useAuth.getState().signedOutReason).toBe('expired');
  });

  it('wires logout to Clerk sign-out for clerk sessions', async () => {
    setClerk({ isSignedIn: true });
    fetchMock.mockResolvedValueOnce(json(200, CLERK_ME));
    render(<ClerkBridge />);
    await waitFor(() => {
      expect(useAuth.getState().provider).toBe('clerk');
    });
    fetchMock.mockClear();
    await logout();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuth.getState().status).toBe('anonymous');
  });

  it('signed out: ends a clerk session and stops sending Clerk tokens', async () => {
    setClerk({ isSignedIn: true });
    fetchMock.mockResolvedValueOnce(json(200, CLERK_ME));
    const view = render(<ClerkBridge />);
    await waitFor(() => {
      expect(useAuth.getState().provider).toBe('clerk');
    });
    setClerk({ isSignedIn: false });
    view.rerender(<ClerkBridge />);
    expect(useAuth.getState()).toMatchObject({ status: 'anonymous', provider: null, user: null });
    // The token provider is cleared, so a request would use the (empty) stored token.
    useAuth.getState().setSession(LOCAL_ME, 'local-tok', 900);
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await api('/api/rooms');
    expect(authHeader(fetchMock.mock.calls.length - 1)).toBe('Bearer local-tok');
  });

  it('signed out: resolves an "unknown" status to anonymous', () => {
    setClerk({ isSignedIn: false });
    render(<ClerkBridge />);
    expect(useAuth.getState().status).toBe('anonymous');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signed out: leaves a SyncLab (local) session alone', () => {
    useAuth.getState().setSession(LOCAL_ME, 'local-tok', 900);
    setClerk({ isSignedIn: false });
    render(<ClerkBridge />);
    expect(useAuth.getState()).toMatchObject({
      status: 'authenticated',
      provider: 'local',
      accessToken: 'local-tok',
    });
  });

  it('ignores a late /api/me answer after Clerk signs out', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((r) => {
        answer = r;
      }),
    );
    setClerk({ isSignedIn: true });
    const view = render(<ClerkBridge />);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    setClerk({ isSignedIn: false });
    view.rerender(<ClerkBridge />);
    answer(json(200, CLERK_ME));
    await new Promise((r) => setTimeout(r, 0));
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().user).toBeNull();
  });
});
