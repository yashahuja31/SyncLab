import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../components/ui/Tooltip';
import { HOME_TITLE } from '../lib/title';
import Landing from './Landing';

afterEach(() => {
  cleanup();
});

describe('Landing page title', () => {
  it('uses the home title, replacing the previous page title', () => {
    document.title = 'Settings · SyncLab';
    render(
      <TooltipProvider>
        <RouterProvider router={createMemoryRouter([{ path: '/', element: <Landing /> }])} />
      </TooltipProvider>,
    );
    expect(screen.getByRole('navigation', { name: 'Account' })).toBeTruthy();
    expect(document.title).toBe(HOME_TITLE);
  });
});
