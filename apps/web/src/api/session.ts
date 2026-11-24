import {
  AUTH_COOKIES,
  CSRF_HEADER,
  type AuthResponse,
  type LoginRequest,
  type RegisterRequest,
} from '@synclab/shared';
import { useAuth } from './auth-store';
import { api, hasSessionCookie, refreshSession, sessionEnded } from './client';

let externalSignOut: (() => Promise<void>) | null = null;

/** Set by the Clerk bridge so sign-out also ends the Clerk session. */
export function setExternalSignOut(fn: (() => Promise<void>) | null): void {
  externalSignOut = fn;
}

/**
 * On app start, restore the session from the refresh cookie if there is one. With Clerk enabled and
 * no SyncLab cookie, the status stays "unknown" until the Clerk bridge reports whether a Clerk
 * session exists, so guarded pages do not bounce to sign-in while Clerk loads.
 */
export async function bootstrapSession({
  waitForClerk = false,
}: { waitForClerk?: boolean } = {}): Promise<void> {
  if (!hasSessionCookie()) {
    if (!waitForClerk) useAuth.getState().clear();
    return;
  }
  try {
    await refreshSession();
  } catch {
    if (!waitForClerk || useAuth.getState().status !== 'authenticated') useAuth.getState().clear();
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
  if (useAuth.getState().provider === 'clerk' && externalSignOut) {
    try {
      await externalSignOut();
    } finally {
      useAuth.getState().clear();
    }
    return;
  }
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

const RETRY_MS = 30_000;

/** Keep the access token fresh while the tab is open (60 s before expiry). */
export function scheduleTokenRefresh(): () => void {
  let timer: number | undefined;
  const plan = () => {
    window.clearTimeout(timer);
    const { status, expiresAt, provider } = useAuth.getState();
    // Clerk renews its own tokens; only SyncLab sessions need the refresh timer.
    if (status !== 'authenticated' || provider !== 'local') return;
    const delay = Math.max(5_000, expiresAt - Date.now() - 60_000);
    timer = window.setTimeout(() => {
      refreshSession().catch((err: unknown) => {
        if (sessionEnded(err)) {
          useAuth.getState().clear('expired');
          return;
        }
        // Offline, rate limited or a server hiccup: the cookie is still valid, so try again soon.
        timer = window.setTimeout(plan, RETRY_MS);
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
