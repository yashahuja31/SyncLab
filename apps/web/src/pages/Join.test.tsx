import type { InvitePreview, Me } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import Join from './Join';

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'ada',
  displayName: 'Ada Lovelace',
  avatarColor: 3,
  email: 'ada@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const ROOM_ID = '00000000-0000-4000-8000-0000000000aa';
const preview = (over: Partial<InvitePreview> = {}): InvitePreview => ({
  roomId: ROOM_ID,
  name: 'Graphs',
  owner: { id: ME.id, username: 'grace', displayName: 'Grace Hopper', avatarColor: 5 },
  memberCount: 1,
  alreadyMember: false,
  ...over,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function renderJoin(code = 'abc123') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/join/:code', element: <Join /> },
      { path: '/rooms/:id', element: <p>room page</p> },
      { path: '/rooms', element: <p>dashboard</p> },
    ],
    { initialEntries: [`/join/${encodeURIComponent(code)}`] },
  );
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useAuth.getState().setSession(ME, 'tok', 900);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Join page', () => {
  it('previews the room and joins it with the invite code', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, preview()))
      .mockResolvedValueOnce(json(200, { id: ROOM_ID }));
    const router = renderJoin('Ab c+1');
    expect(screen.getByRole('status', { name: 'Checking invite' })).toBeTruthy();
    expect(await screen.findByText('Join “Graphs”')).toBeTruthy();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/invites/${encodeURIComponent('Ab c+1')}`);
    expect(screen.getByText(/Owned by Grace Hopper · 1 member$/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Join room' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/rooms/${ROOM_ID}`);
    });
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe(`/api/rooms/${ROOM_ID}/join`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ inviteCode: 'Ab c+1' });
  });

  it('goes straight to the room when the user is already a member', async () => {
    fetchMock.mockResolvedValueOnce(json(200, preview({ alreadyMember: true })));
    const router = renderJoin();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/rooms/${ROOM_ID}`);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows the invalid-invite page on 404', async () => {
    fetchMock.mockResolvedValueOnce(
      json(404, { error: { code: 'invite_not_found', message: 'Not found.' } }),
    );
    renderJoin();
    expect(await screen.findByText('This invite link does not work')).toBeTruthy();
  });

  it('shows a retryable error for other failures', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderJoin();
    expect(await screen.findByText('Could not check this invite')).toBeTruthy();
    expect(
      screen.getByText('Cannot reach SyncLab. Check your connection and try again.'),
    ).toBeTruthy();
    fetchMock.mockResolvedValueOnce(json(200, preview()));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Join “Graphs”')).toBeTruthy();
  });

  it('shows the server message when joining fails', async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, preview({ memberCount: 3 })))
      .mockResolvedValueOnce(
        json(403, { error: { code: 'room_full', message: 'This room is full.' } }),
      );
    renderJoin();
    expect(await screen.findByText(/3 members$/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Join room' }));
    expect(await screen.findByText('This room is full.')).toBeTruthy();
  });
});

describe('Join page title', () => {
  it('says Join a room while checking, then names the room', async () => {
    document.title = 'Rooms · SyncLab';
    fetchMock.mockResolvedValueOnce(json(200, preview()));
    renderJoin();
    expect(document.title).toBe('Join a room · SyncLab');
    await screen.findByText('Join “Graphs”');
    expect(document.title).toBe('Join Graphs · SyncLab');
  });

  it('names the tab after the invalid-invite page', async () => {
    fetchMock.mockResolvedValueOnce(
      json(404, { error: { code: 'invite_not_found', message: 'Not found.' } }),
    );
    renderJoin();
    await screen.findByText('This invite link does not work');
    expect(document.title).toBe('This invite link does not work · SyncLab');
  });
});
