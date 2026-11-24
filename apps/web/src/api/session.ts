import {
  AUTH_COOKIES,
  CSRF_HEADER,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
} from '@synclab/shared';
import { useAuth } from './auth-store';
import { api, hasSessionCookie, refreshSession } from './client';

/** On app start, restore the session from the refresh cookie if there is one. */
export async function bootstrapSession(): Promise<void> {
  if (!hasSessionCookie()) {
    useAuth.getState().clear();
    return;
  }
  try {
    await refreshSession();
  } catch {
    useAuth.getState().clear();
  }
}

function start(res: AuthResponse): AuthResponse {
  useAuth.getState().setSession(res.user, res.accessToken, res.expiresIn);
  return res;
}

export async function login(input: LoginRequest): Promise<AuthResponse> {
  return start(
    await api<AuthResponse>('/api/auth/login', { method: 'POST', body: input, auth: false }),
  );
}

export async function register(input: RegisterRequest): Promise<AuthResponse> {
  return start(
    await api<AuthResponse>('/api/auth/register', { method: 'POST', body: input, auth: false }),
  );
}

export async function logout(): Promise<void> {
  const csrf = document.cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${AUTH_COOKIES.csrf}=`))
    ?.split('=')[1];
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { [CSRF_HEADER]: csrf ? decodeURIComponent(csrf) : '' },
    });
  } finally {
    useAuth.getState().clear();
  }
}

/** Keep the access token fresh while the tab is open (60 s before expiry). */
export function scheduleTokenRefresh(): () => void {
  let timer: number | undefined;
  const plan = () => {
    window.clearTimeout(timer);
    const { status, expiresAt } = useAuth.getState();
    if (status !== 'authenticated') return;
    const delay = Math.max(5_000, expiresAt - Date.now() - 60_000);
    timer = window.setTimeout(() => {
      refreshSession().catch(() => {
        useAuth.getState().clear('expired');
      });
    }, delay);
  };
  plan();
  const unsubscribe = useAuth.subscribe((s, prev) => {
    if (s.expiresAt !== prev.expiresAt || s.status !== prev.status) plan();
  });
  return () => {
    window.clearTimeout(timer);
    unsubscribe();
  };
}
