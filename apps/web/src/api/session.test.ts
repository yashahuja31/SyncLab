import type { AuthResponse, Me } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from './auth-store';
import { ApiError } from './client';
import { bootstrapSession, login, logout, register, scheduleTokenRefresh } from './session';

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
const authBody = (token = 'tok', expiresIn = 900): AuthResponse => ({
  accessToken: token,
  expiresIn,
  user: ME,
});

function setCookie(value: string | null) {
  document.cookie =
    value === null
      ? 'synclab_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
      : `synclab_csrf=${encodeURIComponent(value)}; path=/`;
}

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const headersAt = (i: number) =>
  (fetchMock.mock.calls[i]?.[1].headers ?? {}) as Record<string, string>;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.setState({
    status: 'unknown',
    user: null,
    accessToken: null,
    expiresAt: 0,
    signedOutReason: null,
  });
  setCookie(null);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setCookie(null);
});

describe('bootstrapSession', () => {
  it('makes no request and becomes anonymous when there is no CSRF cookie', async () => {
    await bootstrapSession();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().signedOutReason).toBeNull();
  });

  it('restores the session through the refresh endpoint when the cookie exists', async () => {
    setCookie('csrf-1');
    fetchMock.mockResolvedValueOnce(json(200, authBody('restored', 900)));
    const before = Date.now();
    await bootstrapSession();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/refresh');
    expect(headersAt(0)['x-csrf-token']).toBe('csrf-1');
    const s = useAuth.getState();
    expect(s.status).toBe('authenticated');
    expect(s.accessToken).toBe('restored');
    expect(s.user?.username).toBe('ada');
    expect(s.expiresAt).toBeGreaterThanOrEqual(before + 900_000);
  });

  it('becomes anonymous (without a reason) when the refresh is rejected', async () => {
    setCookie('csrf-1');
    fetchMock.mockResolvedValueOnce(
      json(401, { error: { code: 'invalid_refresh_token', message: 'x' } }),
    );
    await bootstrapSession();
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().signedOutReason).toBeNull();
  });
});

describe('login and register', () => {
  it('login posts the credentials without a bearer token and stores the session', async () => {
    useAuth.setState({ signedOutReason: 'expired', status: 'anonymous' });
    fetchMock.mockResolvedValueOnce(json(200, authBody('login-tok')));
    const res = await login({ identifier: 'ada', password: 'pw' });
    expect(res.accessToken).toBe('login-tok');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ identifier: 'ada', password: 'pw' });
    expect(headersAt(0).authorization).toBeUndefined();
    const s = useAuth.getState();
    expect(s.status).toBe('authenticated');
    expect(s.accessToken).toBe('login-tok');
    expect(s.signedOutReason).toBeNull();
  });

  it('login leaves the store untouched and throws ApiError on bad credentials', async () => {
    useAuth.setState({ status: 'anonymous' });
    fetchMock.mockResolvedValueOnce(
      json(401, { error: { code: 'invalid_credentials', message: 'Wrong.' } }),
    );
    const e = (await login({ identifier: 'ada', password: 'x' }).catch(
      (x: unknown) => x,
    )) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe('invalid_credentials');
    expect(useAuth.getState().status).toBe('anonymous');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('register posts to /api/auth/register and stores the session', async () => {
    fetchMock.mockResolvedValueOnce(json(201, authBody('reg-tok')));
    await register({ username: 'newbie', email: 'n@example.test', password: 'long enough pw' });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/register');
    expect(useAuth.getState().accessToken).toBe('reg-tok');
    expect(useAuth.getState().status).toBe('authenticated');
  });
});

describe('logout', () => {
  it('posts to the logout endpoint with the CSRF header and clears the session', async () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    setCookie('csrf/xyz');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await logout();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/auth/logout');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(headersAt(0)['x-csrf-token']).toBe('csrf/xyz');
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().accessToken).toBeNull();
    expect(useAuth.getState().signedOutReason).toBeNull();
  });

  it('clears the session even when the request fails', async () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(logout()).rejects.toThrow('Failed to fetch');
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().user).toBeNull();
  });
});

describe('scheduleTokenRefresh', () => {
  it('refreshes 60 s before expiry', async () => {
    vi.useFakeTimers();
    useAuth.getState().setSession(ME, 'old', 900);
    fetchMock.mockResolvedValueOnce(json(200, authBody('new', 900)));
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(840_000 - 1);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/refresh');
    expect(useAuth.getState().accessToken).toBe('new');
    stop();
  });

  it('waits at least 5 s even when the token is about to expire', async () => {
    vi.useFakeTimers();
    useAuth.getState().setSession(ME, 'old', 10);
    fetchMock.mockResolvedValueOnce(json(200, authBody('new', 900)));
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    stop();
  });

  it('signs out with reason "expired" when the scheduled refresh is rejected', async () => {
    vi.useFakeTimers();
    useAuth.getState().setSession(ME, 'old', 65);
    fetchMock.mockResolvedValueOnce(
      json(401, { error: { code: 'invalid_refresh_token', message: 'x' } }),
    );
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().signedOutReason).toBe('expired');
    stop();
  });

  it('does nothing while signed out and stops after cleanup', async () => {
    vi.useFakeTimers();
    useAuth.getState().clear();
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
    // Signing in after cleanup must not start a timer.
    useAuth.getState().setSession(ME, 'tok', 70);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('re-plans when a new session starts', async () => {
    vi.useFakeTimers();
    useAuth.getState().clear();
    const stop = scheduleTokenRefresh();
    fetchMock.mockResolvedValueOnce(json(200, authBody('new', 900)));
    useAuth.getState().setSession(ME, 'tok', 120);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    stop();
  });
});
