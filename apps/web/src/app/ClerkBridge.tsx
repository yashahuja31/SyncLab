import { useAuth as useClerkAuth } from '@clerk/react';
import type { Me } from '@synclab/shared';
import { useEffect } from 'react';
import { useAuth } from '../api/auth-store';
import { api, sessionEnded, setTokenProvider } from '../api/client';
import { setExternalSignOut } from '../api/session';

/** Clerk session tokens are renewed by Clerk itself; the SyncLab store only needs a placeholder. */
const CLERK_SESSION_PLACEHOLDER = 'clerk-session';
const ONE_DAY_SEC = 86_400;

/**
 * Connects a Clerk session to SyncLab: API requests carry Clerk's token, the profile comes from
 * /api/me (which links or creates the local account), and signing out of Clerk signs out here.
 * A SyncLab demo-account session is left untouched. Renders nothing.
 */
export function ClerkBridge() {
  const { isLoaded, isSignedIn, getToken, signOut } = useClerkAuth();

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      setTokenProvider(null);
      setExternalSignOut(null);
      const { provider, status, clear } = useAuth.getState();
      if (provider === 'clerk' || status === 'unknown') clear();
      return;
    }
    setTokenProvider((fresh) => getToken(fresh ? { skipCache: true } : undefined));
    setExternalSignOut(() => signOut());
    let cancelled = false;
    api<Me>('/api/me')
      .then((me) => {
        if (!cancelled)
          useAuth.getState().setSession(me, CLERK_SESSION_PLACEHOLDER, ONE_DAY_SEC, 'clerk');
      })
      .catch((err: unknown) => {
        if (!cancelled) useAuth.getState().clear(sessionEnded(err) ? 'expired' : null);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken, signOut]);

  return null;
}
