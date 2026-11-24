import { MotionConfig } from 'motion/react';
import { useEffect } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Toaster } from './components/ui/Toast';
import { TooltipProvider } from './components/ui/Tooltip';
import { watchSystemTheme } from './theme/appearance';

const router = createBrowserRouter([
  {
    path: '/',
    lazy: async () => ({ Component: (await import('./pages/Placeholder')).default }),
  },
  {
    path: '/dev/components',
    lazy: async () => ({ Component: (await import('./pages/dev/ComponentGallery')).default }),
  },
]);

export function App() {
  useEffect(() => watchSystemTheme(), []);
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <RouterProvider router={router} />
        <Toaster />
      </TooltipProvider>
    </MotionConfig>
  );
}
