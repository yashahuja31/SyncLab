import { createBrowserRouter } from 'react-router';
import { ErrorPage, NotFoundPage } from '../pages/system/SystemPages';
import { AppShell } from './AppShell';
import { AuthedRoot } from './AuthedRoot';
import { RedirectIfAuthed, RequireAuth } from './guards';

const page = (load: () => Promise<{ default: React.ComponentType }>) => async () => ({
  Component: (await load()).default,
});

export const router = createBrowserRouter([
  {
    errorElement: <ErrorPage />,
    // While the first page's code loads, show the empty, theme-colored canvas (theme-init.js).
    HydrateFallback: () => null,
    children: [
      { path: '/', lazy: page(() => import('../pages/Landing')) },
      {
        element: <RedirectIfAuthed />,
        children: [
          { path: '/login', lazy: page(() => import('../pages/auth/Login')) },
          { path: '/register', lazy: page(() => import('../pages/auth/Register')) },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AuthedRoot />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { path: '/rooms', lazy: page(() => import('../pages/Dashboard')) },
                  { path: '/settings', lazy: page(() => import('../pages/Settings')) },
                ],
              },
              { path: '/rooms/:id', lazy: page(() => import('../pages/RoomPage')) },
              { path: '/join/:code', lazy: page(() => import('../pages/Join')) },
            ],
          },
        ],
      },
      // The design-system gallery is a development tool; production builds leave it out entirely.
      ...(import.meta.env.DEV
        ? [{ path: '/dev/components', lazy: page(() => import('../pages/dev/ComponentGallery')) }]
        : []),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
