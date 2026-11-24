import type { Me } from '@synclab/shared';
import { create } from 'zustand';

export type AuthStatus = 'unknown' | 'authenticated' | 'anonymous';

/** Why the user is signed out, so the sign-in page can explain it. */
export type SignedOutReason = 'expired' | 'deleted' | null;

type AuthState = {
  status: AuthStatus;
  user: Me | null;
  /** Access token kept in memory only; the refresh token lives in an httpOnly cookie. */
  accessToken: string | null;
  expiresAt: number;
  signedOutReason: SignedOutReason;
  setSession: (user: Me, accessToken: string, expiresInSec: number) => void;
  setUser: (user: Me) => void;
  clear: (reason?: SignedOutReason) => void;
};

export const useAuth = create<AuthState>((set) => ({
  status: 'unknown',
  user: null,
  accessToken: null,
  expiresAt: 0,
  signedOutReason: null,
  setSession: (user, accessToken, expiresInSec) => {
    set({
      status: 'authenticated',
      user,
      accessToken,
      expiresAt: Date.now() + expiresInSec * 1000,
      signedOutReason: null,
    });
  },
  setUser: (user) => {
    set({ user });
  },
  clear: (reason = null) => {
    set({
      status: 'anonymous',
      user: null,
      accessToken: null,
      expiresAt: 0,
      signedOutReason: reason,
    });
  },
}));
