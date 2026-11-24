import { ClerkProvider } from '@clerk/react';
import type { ReactNode } from 'react';
import { CLERK_PUBLISHABLE_KEY } from '../lib/clerk-env';
import { ClerkBridge } from './ClerkBridge';

/** Loaded only when Clerk is configured, so builds without Clerk never ship its code. */
export default function ClerkRoot({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} afterSignOutUrl="/">
      <ClerkBridge />
      {children}
    </ClerkProvider>
  );
}
