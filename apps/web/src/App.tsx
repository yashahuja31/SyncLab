import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { RouterProvider } from 'react-router';
import { useAuth } from './api/auth-store';
import { queryClient } from './api/queries';
import { bootstrapSession, scheduleTokenRefresh } from './api/session';
import { PreferencesSync } from './app/PreferencesSync';
import { router } from './app/router';
import { Toaster } from './components/ui/Toast';
import { TooltipProvider } from './components/ui/Tooltip';
import { watchSystemTheme } from './theme/appearance';

export function App() {
  useEffect(() => watchSystemTheme(), []);
  useEffect(() => {
    void bootstrapSession();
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
