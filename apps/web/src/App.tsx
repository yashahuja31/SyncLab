import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { useAuth } from './api/auth-store';
import { queryClient } from './api/queries';
import { ClerkProvider } from '@clerk/react';
import { bootstrapSession, scheduleTokenRefresh } from './api/session';
import { ClerkBridge } from './app/ClerkBridge';
import { CLERK_PUBLISHABLE_KEY, clerkEnabled } from './lib/clerk-env';
import { PreferencesSync } from './app/PreferencesSync';
import { router } from './app/router';
import { Toaster } from './components/ui/Toast';
import { TooltipProvider } from './components/ui/Tooltip';
import { watchSystemTheme } from './theme/appearance';

function Root() {
  useEffect(() => watchSystemTheme(), []);
  useEffect(() => {
    void bootstrapSession({ waitForClerk: clerkEnabled });
    const stopRefresh = scheduleTokenRefresh();
    // Signing out (or a session that cannot be renewed) drops every cached response.
    const stopClear = useAuth.subscribe((s, prev) => {
      if (prev.status === 'authenticated' && s.status !== 'authenticated') queryClient.clear();
    });
    return () => {
      stopRefresh();
      stopClear();
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <TooltipProvider>
          <RouterProvider router={router} />
          <PreferencesSync />
          <Toaster />
        </TooltipProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

export function App() {
  if (!clerkEnabled) return <Root />;
  return (
    <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY} afterSignOutUrl="/">
      <ClerkBridge />
      <Root />
    </ClerkProvider>
  );
}
