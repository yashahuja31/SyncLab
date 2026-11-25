import type { Me, PublicUser, RoomSummary } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { useUi } from '../app/ui-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import Dashboard from './Dashboard';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const GRACE: PublicUser = {
  id: '00000000-0000-4000-8000-000000000002',
  username: 'grace',
  displayName: 'Grace Hopper',
  avatarColor: 5,
};

const room = (name: string, role: RoomSummary['role'], owner: PublicUser): RoomSummary => ({
  id: `00000000-0000-4000-8000-${String(name.length).padStart(12, '0')}`,
  name,
  role,
  owner,
  memberCount: 2,
  members: [owner],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: new Date().toISOString(),
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/rooms', element: <Dashboard /> }], {
    initialEntries: ['/rooms'],
  });
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.getState().setSession(ME, 'tok', 900);
  useUi.setState(useUi.getInitialState());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Dashboard', () => {
  it('shows the empty state when the user has no rooms', async () => {
    fetchMock.mockResolvedValueOnce(json(200, []));
    renderDashboard();
    expect(await screen.findByText('No rooms yet')).toBeTruthy();
    expect(document.title).toBe('Rooms · SyncLab');
    expect(screen.getByText('0 rooms you can open')).toBeTruthy();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/rooms');
    expect((fetchMock.mock.calls[0]?.[1].headers as Record<string, string>).authorization).toBe(
      'Bearer tok',
    );
  });

  it('opens the create-room dialog from the empty state', async () => {
    fetchMock.mockResolvedValueOnce(json(200, []));
    renderDashboard();
    fireEvent.click(await screen.findByRole('button', { name: 'Create room' }));
    expect(useUi.getState().dialog).toBe('create-room');
  });

  it('shows the server message and a retry button when loading fails', async () => {
    fetchMock.mockResolvedValueOnce(
      json(500, { error: { code: 'internal', message: 'Something broke on our side.' } }),
    );
    renderDashboard();
    expect(await screen.findByText('Your rooms could not be loaded')).toBeTruthy();
    expect(screen.getByText('Something broke on our side.')).toBeTruthy();

    fetchMock.mockResolvedValueOnce(json(200, [room('Graphs', 'owner', ME)]));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Graphs')).toBeTruthy();
    expect(screen.queryByText('Your rooms could not be loaded')).toBeNull();
  });

  it('lists rooms with role and ownership, and links each card to its room', async () => {
    const mine = room('Graphs', 'owner', ME);
    const theirs = room('Compilers', 'viewer', GRACE);
    fetchMock.mockResolvedValueOnce(json(200, [mine, theirs]));
    renderDashboard();
    expect(await screen.findByText('2 rooms you can open')).toBeTruthy();
    expect(screen.getByText('You own this room')).toBeTruthy();
    expect(screen.getByText('Owned by Grace Hopper')).toBeTruthy();
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.getByText('Viewer')).toBeTruthy();
    const link = screen.getByRole('link', { name: /Graphs/ });
    expect(link.getAttribute('href')).toBe(`/rooms/${mine.id}`);
    expect(screen.getByRole('button', { name: 'Actions for Compilers' })).toBeTruthy();
  });

  it('filters by room name or owner and shows a no-results state', async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, [room('Graphs', 'owner', ME), room('Compilers', 'editor', GRACE)]),
    );
    renderDashboard();
    await screen.findByText('Graphs');
    const search = screen.getByRole('textbox', { name: 'Search rooms' });

    fireEvent.change(search, { target: { value: 'grace' } });
    expect(screen.queryByText('Graphs')).toBeNull();
    expect(screen.getByText('Compilers')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText(/No rooms match/)).toBeTruthy();
  });

  it('shows skeletons while the rooms are loading', async () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((r) => {
        resolve = r;
      }),
    );
    renderDashboard();
    expect(screen.getByText('Your shared workspaces')).toBeTruthy();
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
    resolve(json(200, []));
    await waitFor(() => {
      expect(screen.getByText('No rooms yet')).toBeTruthy();
    });
  });
});
