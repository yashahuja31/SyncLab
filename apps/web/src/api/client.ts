import {
  ApiErrorSchema,
  AUTH_COOKIES,
  AuthResponseSchema,
  CSRF_HEADER,
  type AuthResponse,
} from '@synclab/shared';
import { useAuth } from './auth-store';

/** An error response from the API, with its stable machine-readable code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { path: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field-level messages keyed by path (first message wins). */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details) out[d.path] ??= d.message;
    return out;
  }
}

export const NETWORK_ERROR = new ApiError(
  0,
  'network',
  'Cannot reach SyncLab. Check your connection and try again.',
);

function readCookie(name: string): string | null {
  for (const part of document.cookie.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** True when a refresh cookie probably exists (its CSRF twin is readable; the refresh cookie is not). */
export function hasSessionCookie(): boolean {
  return readCookie(AUTH_COOKIES.csrf) !== null;
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await res.json());
    if (parsed.success) {
      const e = parsed.data.error;
      return new ApiError(res.status, e.code, e.message, e.details ?? []);
    }
  } catch {
    // Non-JSON body (e.g. a proxy error page).
  }
  return new ApiError(res.status, 'http_error', 'Something went wrong on our side. Try again.');
}

let refreshing: Promise<AuthResponse> | null = null;

/**
 * Rotate the refresh cookie and obtain a new access token. Concurrent callers share one request,
 * so a burst of expired requests never presents the same refresh token twice.
 */
export function refreshSession(): Promise<AuthResponse> {
  refreshing ??= (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { [CSRF_HEADER]: readCookie(AUTH_COOKIES.csrf) ?? '' },
      });
      if (!res.ok) throw await toApiError(res);
      const body = AuthResponseSchema.parse(await res.json());
      useAuth.getState().setSession(body.user, body.accessToken, body.expiresIn);
      return body;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

const EXPIRY_MARGIN_MS = 60_000;

type RequestOptions = { method?: string; body?: unknown; auth?: boolean; signal?: AbortSignal };

/**
 * JSON request to the SyncLab API. Authenticated requests refresh the access token shortly before
 * it expires and retry once after a 401 caused by expiry. If the session cannot be renewed the user
 * is signed out with reason "expired".
 */
export async function api<T>(
  path: string,
  { method = 'GET', body, auth = true, signal }: RequestOptions = {},
): Promise<T> {
  const send = async (): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (auth) {
      const token = useAuth.getState().accessToken;
      if (token) headers.authorization = `Bearer ${token}`;
    }
    try {
      return await fetch(path, {
        method,
        headers,
        credentials: 'same-origin',
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(signal ? { signal } : {}),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw NETWORK_ERROR;
    }
  };

  if (
    auth &&
    useAuth.getState().status === 'authenticated' &&
    Date.now() > useAuth.getState().expiresAt - EXPIRY_MARGIN_MS
  ) {
    await refreshSession().catch(() => undefined);
  }

  let res = await send();
  if (res.status === 401 && auth) {
    const err = await toApiError(res);
    if (
      err.code === 'token_expired' ||
      err.code === 'invalid_token' ||
      err.code === 'missing_token'
    ) {
      try {
        await refreshSession();
      } catch {
        useAuth.getState().clear('expired');
        throw err;
      }
      res = await send();
    } else {
      if (err.code === 'account_deleted') useAuth.getState().clear('deleted');
      throw err;
    }
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
