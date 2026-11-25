import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorPage,
  ForbiddenRoom,
  InviteInvalid,
  NotFoundPage,
  RemovedFromRoom,
  RoomGone,
} from './SystemPages';

function renderAt(element: ReactNode) {
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: '/', element }], { initialEntries: ['/'] })}
    />,
  );
}

function Boom(): ReactNode {
  throw new Error('render failed');
}

beforeEach(() => {
  document.title = 'Graphs · SyncLab';
});
afterEach(() => {
  cleanup();
});

describe('system page titles', () => {
  it.each([
    ['not found', <NotFoundPage key="p" />, 'There is nothing at this address'],
    ['forbidden room', <ForbiddenRoom key="p" />, 'You do not have access to this room'],
    ['deleted room', <RoomGone key="p" />, 'This room was deleted'],
    ['removed from room', <RemovedFromRoom key="p" />, 'You were removed from this room'],
    ['invalid invite', <InviteInvalid key="p" />, 'This invite link does not work'],
  ])('names the tab after the %s page', (_name, page, title) => {
    renderAt(page);
    expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(document.title).toBe(`${title} · SyncLab`);
  });

  it('names the tab after the error page when a route fails to render', () => {
    // React logs the caught render error; keep the test output readable.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <RouterProvider
        router={createMemoryRouter([{ path: '/', element: <Boom />, errorElement: <ErrorPage /> }])}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeTruthy();
    expect(document.title).toBe('Something went wrong · SyncLab');
    vi.restoreAllMocks();
  });

  it('shows the not-found page and title for an unknown route', () => {
    render(
      <RouterProvider
        router={createMemoryRouter(
          [{ path: '/', element: <p>home</p>, errorElement: <ErrorPage /> }],
          { initialEntries: ['/nowhere'] },
        )}
      />,
    );
    expect(document.title).toBe('There is nothing at this address · SyncLab');
  });
});
