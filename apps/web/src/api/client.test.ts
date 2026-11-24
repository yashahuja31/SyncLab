import type { AuthResponse, Me } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from './auth-store';
import { api, ApiError, hasSessionCookie, NETWORK_ERROR, refreshSession } from './client';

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

const apiErr = (status: number, code: string, message = code, details?: unknown) =>
  json(status, { error: { code, message, ...(details ? { details } : {}) } });

const authBody = (token = 'fresh-token', expiresIn = 900): AuthResponse => ({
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

type Call = { url: string; init: RequestInit };
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const calls = (): Call[] => fetchMock.mock.calls.map(([url, init]) => ({ url, init }));
const headersOf = (c: Call) => (c.init.headers ?? {}) as Record<string, string>;
const refreshCalls = () => calls().filter((c) => c.url === '/api/auth/refresh');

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
  vi.unstubAllGlobals();
  setCookie(null);
});

describe('api()', () => {
  it('returns the parsed JSON body on success and sends same-origin credentials', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { hello: 'world' }));
    await expect(api('/api/thing')).resolves.toEqual({ hello: 'world' });
    const [c] = calls();
    expect(c?.url).toBe('/api/thing');
    expect(c?.init.method).toBe('GET');
    expect(c?.init.credentials).toBe('same-origin');
    expect(c?.init.body).toBeUndefined();
    expect(headersOf(c!)['content-type']).toBeUndefined();
  });

  it('serialises a JSON body with a content type', async () => {
    fetchMock.mockResolvedValueOnce(json(201, { id: 1 }));
    await api('/api/rooms', { method: 'POST', body: { name: 'x' } });
    const [c] = calls();
    expect(c?.init.method).toBe('POST');
    expect(c?.init.body).toBe('{"name":"x"}');
    expect(headersOf(c!)['content-type']).toBe('application/json');
  });

  it('returns undefined for 204 No Content', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api('/api/rooms/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('turns an error body into an ApiError with code, details and fieldErrors()', async () => {
    fetchMock.mockResolvedValueOnce(
      apiErr(400, 'validation_failed', 'Check the highlighted fields.', [
        { path: 'name', message: 'Too long.' },
        { path: 'name', message: 'Second message is ignored.' },
        { path: 'language', message: 'Pick a language.' },
      ]),
    );
    const err = await api('/api/rooms', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const e = err as ApiError;
    expect(e.status).toBe(400);
    expect(e.code).toBe('validation_failed');
    expect(e.message).toBe('Check the highlighted fields.');
    expect(e.details).toHaveLength(3);
    expect(e.fieldErrors()).toEqual({ name: 'Too long.', language: 'Pick a language.' });
  });

  it('maps a non-JSON error body to http_error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
    const e = (await api('/api/rooms').catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(502);
    expect(e.code).toBe('http_error');
    expect(e.details).toEqual([]);
  });

  it('maps JSON that is not the error envelope to http_error', async () => {
    fetchMock.mockResolvedValueOnce(json(500, { oops: true }));
    const e = (await api('/api/rooms').catch((x: unknown) => x)) as ApiError;
    expect(e.code).toBe('http_error');
    expect(e.status).toBe(500);
  });

  it('maps a network failure to NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const e = await api('/api/rooms').catch((x: unknown) => x);
    expect(e).toBe(NETWORK_ERROR);
    expect((e as ApiError).code).toBe('network');
    expect((e as ApiError).status).toBe(0);
  });

  it('rethrows an AbortError instead of reporting a network failure', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    const e = await api('/api/rooms').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DOMException);
    expect((e as DOMException).name).toBe('AbortError');
  });

  it('sends the bearer token only for authenticated requests', async () => {
    useAuth.getState().setSession(ME, 'tok-1', 900);
    fetchMock.mockImplementation(() => Promise.resolve(json(200, {})));
    await api('/api/rooms');
    await api('/api/auth/login', { method: 'POST', body: {}, auth: false });
    const [authed, anon] = calls();
    expect(headersOf(authed!).authorization).toBe('Bearer tok-1');
    expect(headersOf(anon!).authorization).toBeUndefined();
  });

  it('does not send an Authorization header when there is no token', async () => {
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await api('/api/rooms');
    expect(headersOf(calls()[0]!).authorization).toBeUndefined();
  });
});

describe('api() session renewal', () => {
  it('refreshes exactly once after a 401 token_expired and retries with the new token', async () => {
    useAuth.getState().setSession(ME, 'old-token', 900);
    setCookie('csrf-123');
    fetchMock
      .mockResolvedValueOnce(apiErr(401, 'token_expired'))
      .mockResolvedValueOnce(json(200, authBody('new-token')))
      .mockResolvedValueOnce(json(200, [{ id: 'r1' }]));

    await expect(api('/api/rooms')).resolves.toEqual([{ id: 'r1' }]);

    const cs = calls();
    expect(cs.map((c) => c.url)).toEqual(['/api/rooms', '/api/auth/refresh', '/api/rooms']);
    expect(headersOf(cs[0]!).authorization).toBe('Bearer old-token');
    expect(headersOf(cs[2]!).authorization).toBe('Bearer new-token');
    expect(useAuth.getState().accessToken).toBe('new-token');
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it.each(['invalid_token', 'missing_token'])('also refreshes after a 401 %s', async (code) => {
    useAuth.getState().setSession(ME, 'old-token', 900);
    fetchMock
      .mockResolvedValueOnce(apiErr(401, code))
      .mockResolvedValueOnce(json(200, authBody()))
      .mockResolvedValueOnce(json(200, { ok: true }));
    await expect(api('/api/rooms')).resolves.toEqual({ ok: true });
    expect(refreshCalls()).toHaveLength(1);
  });

  it('sends the CSRF header from the synclab_csrf cookie on refresh', async () => {
    setCookie('csrf value/with=chars');
    fetchMock.mockResolvedValueOnce(json(200, authBody()));
    await refreshSession();
    const [c] = refreshCalls();
    expect(c?.init.method).toBe('POST');
    expect(c?.init.credentials).toBe('same-origin');
    expect(headersOf(c!)['x-csrf-token']).toBe('csrf value/with=chars');
  });

  it('shares ONE refresh between two concurrent expired requests', async () => {
    useAuth.getState().setSession(ME, 'old-token', 900);
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((r) => {
      releaseRefresh = r;
    });
    fetchMock.mockImplementation(async (url, init) => {
      if (url === '/api/auth/refresh') {
        await refreshGate;
        return json(200, authBody('new-token'));
      }
      const auth = (init.headers as Record<string, string>).authorization;
      return auth === 'Bearer new-token'
        ? json(200, { url })
        : apiErr(401, 'token_expired', 'Expired');
    });

    const a = api('/api/a');
    const b = api('/api/b');
    // Let both first attempts fail and join the refresh before it resolves.
    await vi.waitFor(() => {
      expect(calls().filter((c) => c.url !== '/api/auth/refresh')).toHaveLength(2);
    });
    releaseRefresh();

    await expect(Promise.all([a, b])).resolves.toEqual([{ url: '/api/a' }, { url: '/api/b' }]);
    expect(refreshCalls()).toHaveLength(1);
  });

  it('signs out with reason "expired" when the refresh fails, and rethrows the original 401', async () => {
    useAuth.getState().setSession(ME, 'old-token', 900);
    fetchMock
      .mockResolvedValueOnce(apiErr(401, 'token_expired', 'Your session expired.'))
      .mockResolvedValueOnce(apiErr(401, 'invalid_refresh_token'));

    const e = (await api('/api/rooms').catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(401);
    expect(e.code).toBe('token_expired');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const s = useAuth.getState();
    expect(s.status).toBe('anonymous');
    expect(s.accessToken).toBeNull();
    expect(s.user).toBeNull();
    expect(s.signedOutReason).toBe('expired');
  });

  it('signs out with reason "deleted" on 401 account_deleted, without refreshing', async () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    fetchMock.mockResolvedValueOnce(apiErr(401, 'account_deleted', 'Gone.'));
    const e = (await api('/api/rooms').catch((x: unknown) => x)) as ApiError;
    expect(e.code).toBe('account_deleted');
    expect(refreshCalls()).toHaveLength(0);
    expect(useAuth.getState().status).toBe('anonymous');
    expect(useAuth.getState().signedOutReason).toBe('deleted');
  });

  it('does not refresh or sign out for a 401 on an unauthenticated request', async () => {
    fetchMock.mockResolvedValueOnce(apiErr(401, 'invalid_credentials', 'Wrong password.'));
    const e = (await api('/api/auth/login', { method: 'POST', body: {}, auth: false }).catch(
      (x: unknown) => x,
    )) as ApiError;
    expect(e.code).toBe('invalid_credentials');
    expect(refreshCalls()).toHaveLength(0);
    expect(useAuth.getState().status).toBe('unknown');
  });

  it('does not refresh for other 401 codes and keeps the session', async () => {
    useAuth.getState().setSession(ME, 'tok', 900);
    fetchMock.mockResolvedValueOnce(apiErr(401, 'wrong_password', 'Wrong password.'));
    const e = (await api('/api/me/password', { method: 'POST', body: {} }).catch(
      (x: unknown) => x,
    )) as ApiError;
    expect(e.code).toBe('wrong_password');
    expect(refreshCalls()).toHaveLength(0);
    expect(useAuth.getState().status).toBe('authenticated');
  });

  it('refreshes proactively when the token expires within 60 s', async () => {
    useAuth.getState().setSession(ME, 'old-token', 30);
    fetchMock
      .mockResolvedValueOnce(json(200, authBody('new-token')))
      .mockResolvedValueOnce(json(200, { ok: true }));
    await api('/api/rooms');
    const cs = calls();
    expect(cs.map((c) => c.url)).toEqual(['/api/auth/refresh', '/api/rooms']);
    expect(headersOf(cs[1]!).authorization).toBe('Bearer new-token');
  });

  it('does not refresh proactively when the token has more than 60 s left', async () => {
    useAuth.getState().setSession(ME, 'tok', 120);
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await api('/api/rooms');
    expect(refreshCalls()).toHaveLength(0);
  });

  it('still sends the request when a proactive refresh fails', async () => {
    useAuth.getState().setSession(ME, 'old-token', 30);
    fetchMock
      .mockResolvedValueOnce(apiErr(429, 'rate_limited'))
      .mockResolvedValueOnce(json(200, { ok: true }));
    await expect(api('/api/rooms')).resolves.toEqual({ ok: true });
    expect(headersOf(calls()[1]!).authorization).toBe('Bearer old-token');
    expect(useAuth.getState().status).toBe('authenticated');
  });
});

describe('hasSessionCookie', () => {
  it('reflects whether the CSRF twin cookie is present', () => {
    expect(hasSessionCookie()).toBe(false);
    setCookie('abc');
    expect(hasSessionCookie()).toBe(true);
    setCookie(null);
    expect(hasSessionCookie()).toBe(false);
  });
});
