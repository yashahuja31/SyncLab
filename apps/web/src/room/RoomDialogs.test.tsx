import type { Member, PublicUser, RoomDetail } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../api/auth-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import { useToasts } from '../lib/toast';
import { InviteDialog, MembersDialog } from './RoomDialogs';

const user = (n: number, username: string, displayName: string): PublicUser => ({
  id: `00000000-0000-4000-8000-00000000000${String(n)}`,
  username,
  displayName,
  avatarColor: n,
});
const ADA = user(1, 'ada', 'Ada Lovelace');
const GRACE = user(2, 'grace', 'Grace Hopper');
const ALAN = user(3, 'alan', 'Alan Turing');
const ROOM_ID = '00000000-0000-4000-8000-0000000000aa';

const room = (
  role: RoomDetail['role'],
  inviteCode: string | null = 'INVITE-code_123',
): RoomDetail => ({
  id: ROOM_ID,
  name: 'Graphs',
  role,
  owner: ADA,
  memberCount: 3,
  members: [ADA, GRACE, ALAN],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: '2026-01-01T00:00:00.000Z',
  inviteCode,
});
const MEMBERS: Member[] = [
  { user: ADA, role: 'owner', joinedAt: '2026-01-01T00:00:00.000Z' },
  { user: GRACE, role: 'editor', joinedAt: '2026-01-02T00:00:00.000Z' },
  { user: ALAN, role: 'viewer', joinedAt: '2026-01-03T00:00:00.000Z' },
];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init.method ?? 'GET'} ${url}`);

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>,
  );
}

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  // Radix Select scrolls the selected item into view and checks pointer capture.
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.releasePointerCapture = vi.fn();
  useAuth
    .getState()
    .setSession(
      { ...ADA, email: 'a@x.test', createdAt: '2026-01-01T00:00:00.000Z', authProvider: 'local' },
      'tok',
      900,
    );
  useToasts.setState({ items: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MembersDialog', () => {
  it('does not load members while closed', () => {
    wrap(
      <MembersDialog
        room={room('owner')}
        selfId={ADA.id}
        onlineIds={new Set()}
        open={false}
        onOpenChange={vi.fn()}
      />,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives the owner role pickers and remove buttons for everyone but the owner', async () => {
    fetchMock.mockResolvedValueOnce(json(200, MEMBERS));
    wrap(
      <MembersDialog
        room={room('owner')}
        selfId={ADA.id}
        onlineIds={new Set([GRACE.id])}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const list = await screen.findByRole('list', { name: 'Room members' });
    await within(list).findByText('@grace');
    expect(calls()).toEqual([`GET /api/rooms/${ROOM_ID}/members`]);
    expect(within(list).getByText('(you)')).toBeTruthy();
    expect(within(list).getByText('Owner')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Role for Grace Hopper' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Role for Alan Turing' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Role for Ada Lovelace' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Grace Hopper' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Ada Lovelace' })).toBeNull();
  });

  it('shows read-only role chips to non-owners', async () => {
    fetchMock.mockResolvedValueOnce(json(200, MEMBERS));
    wrap(
      <MembersDialog
        room={room('editor', null)}
        selfId={GRACE.id}
        onlineIds={new Set()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const list = await screen.findByRole('list', { name: 'Room members' });
    await within(list).findByText('@alan');
    expect(within(list).getByText('Owner')).toBeTruthy();
    expect(within(list).getByText('Editor')).toBeTruthy();
    expect(within(list).getByText('Viewer')).toBeTruthy();
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    expect(screen.getByText('People in this room and what they can do.')).toBeTruthy();
  });

  it('removes a member only after confirmation and reloads the list', async () => {
    fetchMock.mockResolvedValueOnce(json(200, MEMBERS));
    wrap(
      <MembersDialog
        room={room('owner')}
        selfId={ADA.id}
        onlineIds={new Set()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Alan Turing' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove Alan Turing?' });
    expect(calls()).toHaveLength(1);
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json(200, MEMBERS.slice(0, 2)));
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(screen.queryByText('@alan')).toBeNull();
    });
    expect(calls()).toEqual([
      `GET /api/rooms/${ROOM_ID}/members`,
      `DELETE /api/rooms/${ROOM_ID}/members/${ALAN.id}`,
      `GET /api/rooms/${ROOM_ID}/members`,
    ]);
    expect(useToasts.getState().items.map((t) => t.title)).toContain('Alan Turing was removed');
  });

  it('tells the owner when removing fails', async () => {
    fetchMock.mockResolvedValueOnce(json(200, MEMBERS));
    wrap(
      <MembersDialog
        room={room('owner')}
        selfId={ADA.id}
        onlineIds={new Set()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Grace Hopper' }));
    const confirm = await screen.findByRole('alertdialog');
    fetchMock.mockResolvedValueOnce(
      json(403, { error: { code: 'forbidden', message: 'Only the owner can do that.' } }),
    );
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(useToasts.getState().items).toMatchObject([
        {
          title: 'Could not remove that member',
          tone: 'danger',
          description: 'Only the owner can do that.',
        },
      ]);
    });
  });

  it('changes a role through the picker', async () => {
    fetchMock.mockResolvedValueOnce(json(200, MEMBERS));
    wrap(
      <MembersDialog
        room={room('owner')}
        selfId={ADA.id}
        onlineIds={new Set()}
        open
        onOpenChange={vi.fn()}
      />,
    );
    const trigger = await screen.findByRole('combobox', { name: 'Role for Grace Hopper' });
    fireEvent.keyDown(trigger, { key: 'Enter' });
    const option = await screen.findByRole('option', { name: 'Viewer' });
    fetchMock
      .mockResolvedValueOnce(json(200, { ...MEMBERS[1], role: 'viewer' }))
      .mockResolvedValueOnce(json(200, MEMBERS));
    fireEvent.keyDown(option, { key: 'Enter' });
    await waitFor(() => {
      expect(calls()).toContain(`PATCH /api/rooms/${ROOM_ID}/members/${GRACE.id}`);
    });
    const patch = fetchMock.mock.calls.find(([, init]) => init.method === 'PATCH');
    expect(JSON.parse(patch?.[1].body as string)).toEqual({ role: 'viewer' });
  });
});

describe('InviteDialog', () => {
  it('shows the invite link with copy, new-link and turn-off actions', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    wrap(<InviteDialog room={room('owner')} open onOpenChange={vi.fn()} />);
    const link = screen.getByRole<HTMLInputElement>('textbox', { name: 'Invite link' });
    expect(link.value).toBe(`${window.location.origin}/join/INVITE-code_123`);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(link.value);
    });
    expect(screen.queryByRole('button', { name: 'Create invite link' })).toBeNull();
  });

  it('turns invites off with DELETE /invite', async () => {
    wrap(<InviteDialog room={room('owner')} open onOpenChange={vi.fn()} />);
    fetchMock.mockResolvedValueOnce(json(200, { inviteCode: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn off invites' }));
    await waitFor(() => {
      expect(calls()).toEqual([`DELETE /api/rooms/${ROOM_ID}/invite`]);
    });
    await waitFor(() => {
      expect(useToasts.getState().items.map((t) => t.title)).toContain('Invites turned off');
    });
  });

  it('asks before replacing the link', async () => {
    wrap(<InviteDialog room={room('owner')} open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'New link' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Create a new invite link?' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json(200, { inviteCode: 'NEW-code_456' }));
    fireEvent.click(within(confirm).getByRole('button', { name: 'Create new link' }));
    await waitFor(() => {
      expect(calls()).toEqual([`POST /api/rooms/${ROOM_ID}/invite/regenerate`]);
    });
  });

  it('offers to create a link when invites are off', async () => {
    wrap(<InviteDialog room={room('owner', null)} open onOpenChange={vi.fn()} />);
    expect(screen.getByText(/Invites are off/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Invite link' })).toBeNull();
    fetchMock.mockResolvedValueOnce(json(200, { inviteCode: 'NEW-code_456' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create invite link' }));
    await waitFor(() => {
      expect(calls()).toEqual([`POST /api/rooms/${ROOM_ID}/invite/regenerate`]);
    });
  });
});
