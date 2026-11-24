import { AUTH_COOKIES } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from './auth-store';
import { api, ApiError, NETWORK_ERROR, sessionEnded, setTokenProvider } from './client';
import { scheduleTokenRefresh } from './session';

const me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada',
  avatarColor: 0,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local' as const,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status: number, code: string) => json(status, { error: { code, message: code } });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  document.cookie = `${AUTH_COOKIES.csrf}=csrf-value; path=/`;
  useAuth.setState({
    status: 'authenticated',
    user: me,
    accessToken: 'local-token',
    expiresAt: Date.now() + 10 * 60_000,
    signedOutReason: null,
    provider: 'local',
  });
});

afterEach(() => {
  setTokenProvider(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const authHeader = (call: number) =>
  (
    (fetchMock.mock.calls[call]?.[1] as RequestInit | undefined)?.headers as
      Record<string, string> | undefined
  )?.authorization;

describe('external token provider (Clerk)', () => {
  it('uses the provider token instead of the stored one', async () => {
    const provider = vi.fn(() => Promise.resolve('clerk-token'));
    setTokenProvider(provider);
    fetchMock.mockResolvedValueOnce(json(200, { ok: true }));
    await api('/api/me');
    expect(authHeader(0)).toBe('Bearer clerk-token');
    expect(provider).toHaveBeenCalledWith(false);
  });

  it('retries a 401 once with a fresh provider token and never calls /api/auth/refresh', async () => {
    const provider = vi.fn((fresh: boolean) =>
      Promise.resolve(fresh ? 'fresh-token' : 'stale-token'),
    );
    setTokenProvider(provider);
    fetchMock
      .mockResolvedValueOnce(apiError(401, 'token_expired'))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api('/api/rooms')).resolves.toEqual({ ok: 1 });
    expect(authHeader(1)).toBe('Bearer fresh-token');
    expect(fetchMock.mock.calls.map((c): unknown => c[0])).toEqual(['/api/rooms', '/api/rooms']);
  });

  it('signs out when even a fresh provider token is rejected', async () => {
    setTokenProvider(() => Promise.resolve('bad'));
    fetchMock.mockResolvedValue(apiError(401, 'invalid_token'));
    await expect(api('/api/rooms')).rejects.toBeInstanceOf(ApiError);
    expect(useAuth.getState()).toMatchObject({ status: 'anonymous', signedOutReason: 'expired' });
  });

  it('skips the proactive SyncLab refresh when a provider is set', async () => {
    useAuth.setState({ expiresAt: Date.now() + 1_000 });
    setTokenProvider(() => Promise.resolve('clerk-token'));
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await api('/api/me');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('transient refresh failures keep the session', () => {
  it('sessionEnded is true only for 401 and 403', () => {
    expect(sessionEnded(new ApiError(401, 'session_expired', ''))).toBe(true);
    expect(sessionEnded(new ApiError(403, 'csrf_failed', ''))).toBe(true);
    expect(sessionEnded(new ApiError(429, 'rate_limited', ''))).toBe(false);
    expect(sessionEnded(new ApiError(502, 'http_error', ''))).toBe(false);
    expect(sessionEnded(NETWORK_ERROR)).toBe(false);
    expect(sessionEnded(new Error('x'))).toBe(false);
  });

  it('a 401 whose refresh fails offline rethrows the network error and stays signed in', async () => {
    fetchMock
      .mockResolvedValueOnce(apiError(401, 'token_expired'))
      .mockRejectedValueOnce(new TypeError('offline'));
    await expect(api('/api/rooms')).rejects.toBe(NETWORK_ERROR);
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it('a 401 whose refresh is rejected by the server signs out', async () => {
    fetchMock
      .mockResolvedValueOnce(apiError(401, 'token_expired'))
      .mockResolvedValueOnce(apiError(401, 'session_expired'));
    await expect(api('/api/rooms')).rejects.toMatchObject({ code: 'token_expired' });
    expect(useAuth.getState()).toMatchObject({ status: 'anonymous', signedOutReason: 'expired' });
  });

  it('the scheduled refresh retries after a network failure instead of signing out', async () => {
    vi.useFakeTimers();
    useAuth.setState({ expiresAt: Date.now() + 61_000 });
    fetchMock
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(json(200, { accessToken: 'renewed', expiresIn: 900, user: me }));
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAuth.getState().status).toBe('authenticated');
    await vi.advanceTimersByTimeAsync(40_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(useAuth.getState().accessToken).toBe('renewed');
    stop();
  });

  it('the scheduled refresh does nothing for Clerk sessions', async () => {
    vi.useFakeTimers();
    useAuth.setState({ provider: 'clerk', expiresAt: Date.now() + 61_000 });
    const stop = scheduleTokenRefresh();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).not.toHaveBeenCalled();
    stop();
  });
});
