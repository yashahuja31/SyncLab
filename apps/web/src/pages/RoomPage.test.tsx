import type { Execution, Me, RoomDetail, RoomEvent } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useAuth } from '../api/auth-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import { useToasts } from '../lib/toast';
import type { RoomConnectionState } from '../room/room-connection';

type FakeConn = {
  roomId: string;
  doc: Y.Doc;
  provider: { awareness: Awareness };
  store: StoreApi<RoomConnectionState>;
  retryNow: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  emit: (event: RoomEvent) => void;
};
const conns = vi.hoisted(() => [] as FakeConn[]);

// A RoomConnection without sockets; tests drive its state store directly.
vi.mock('../room/room-connection', () => ({
  RoomConnection: class {
    readonly doc = new Y.Doc();
    readonly provider = { awareness: new Awareness(this.doc) };
    readonly retryNow = vi.fn();
    readonly destroy = vi.fn();
    readonly store: StoreApi<RoomConnectionState>;
    private readonly listeners = new Set<(event: RoomEvent) => void>();
    onEvent(listener: (event: RoomEvent) => void) {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    }
    emit(event: RoomEvent) {
      for (const l of this.listeners) l(event);
    }
    constructor(
      readonly roomId: string,
      role: RoomConnectionState['role'],
    ) {
      this.store = createStore<RoomConnectionState>(() => ({
        status: 'connecting',
        synced: false,
        role,
        gone: null,
        lastEvent: null,
      }));
      conns.push(this);
    }
  },
}));
vi.mock('../room/editor/CodeEditor', () => ({
  default: ({ readOnly }: { readOnly: boolean }) => (
    <div data-testid="code-editor" data-readonly={String(readOnly)} />
  ),
}));
vi.mock('../room/whiteboard/WhiteboardPane', () => ({
  default: ({ readOnly }: { readOnly: boolean }) => (
    <div data-testid="whiteboard" data-readonly={String(readOnly)} />
  ),
}));

const { default: RoomPage } = await import('./RoomPage');

const ME: Me = {
  id: '00000000-0000-4000-8000-000000000001',
  username: 'grace',
  displayName: 'Grace Hopper',
  avatarColor: 2,
  email: 'grace@example.test',
  createdAt: '2026-01-01T00:00:00.000Z',
  authProvider: 'local',
};
const ROOM_ID = '00000000-0000-4000-8000-0000000000aa';
const room = (role: RoomDetail['role']): RoomDetail => ({
  id: ROOM_ID,
  name: 'Graphs',
  role,
  owner: { ...ME, id: '00000000-0000-4000-8000-000000000009', displayName: 'Ada' },
  memberCount: 2,
  members: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastActivityAt: '2026-01-01T00:00:00.000Z',
  inviteCode: role === 'owner' ? 'INVITE-code_123' : null,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

let executeResponse: () => Response = () => json(202, { jobId: 'job-1' });

function serve(roomResponse: () => Response) {
  fetchMock.mockImplementation((url) => {
    if (url === `/api/rooms/${ROOM_ID}`) return Promise.resolve(roomResponse());
    if (url === '/api/me/preferences')
      return Promise.resolve(json(404, { error: { code: 'not_found', message: 'x' } }));
    if (url === `/api/rooms/${ROOM_ID}/executions`) return Promise.resolve(json(200, []));
    if (url === `/api/rooms/${ROOM_ID}/execute`) return Promise.resolve(executeResponse());
    return Promise.resolve(json(500, { error: { code: 'unexpected', message: url } }));
  });
}

function renderRoom() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider
          router={createMemoryRouter(
            [
              { path: '/rooms/:id', element: <RoomPage /> },
              { path: '/rooms', element: <p>dashboard</p> },
            ],
            { initialEntries: [`/rooms/${ROOM_ID}`] },
          )}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const conn = () => {
  const c = conns.at(-1);
  if (!c) throw new Error('no connection was created');
  return c;
};
const setConn = (patch: Partial<RoomConnectionState>) => {
  act(() => {
    conn().store.setState(patch);
  });
};

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  conns.length = 0;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  useAuth.getState().setSession(ME, 'tok', 900);
  useToasts.setState({ items: [] });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('RoomPage access states', () => {
  it('shows the forbidden page for a 403 and does not connect', async () => {
    serve(() => json(403, { error: { code: 'forbidden', message: 'Not a member.' } }));
    renderRoom();
    expect(await screen.findByText('You do not have access to this room')).toBeTruthy();
    expect(conns).toHaveLength(0);
  });

  it('shows the deleted page for a 404', async () => {
    serve(() => json(404, { error: { code: 'room_not_found', message: 'No room.' } }));
    renderRoom();
    expect(await screen.findByText('This room was deleted')).toBeTruthy();
    expect(conns).toHaveLength(0);
  });

  it.each([
    ['removed', 'You were removed from this room'],
    ['deleted', 'This room was deleted'],
    ['forbidden', 'You do not have access to this room'],
  ] as const)('replaces the workspace when the connection reports "%s"', async (gone, title) => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    setConn({ gone });
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Syncing room' })).toBeNull();
  });
});

describe('RoomPage workspace', () => {
  it('connects once the room loads, with the room role, and waits for the first sync', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    expect(await screen.findByRole('status', { name: 'Syncing room' })).toBeTruthy();
    expect(conns).toHaveLength(1);
    expect(conn().roomId).toBe(ROOM_ID);
    expect(screen.queryByTestId('code-editor')).toBeNull();
    setConn({ synced: true, status: 'connected' });
    expect((await screen.findAllByTestId('code-editor'))[0]?.dataset.readonly).toBe('false');
    // Presence announces the signed-in user.
    expect(conn().provider.awareness.getLocalState()).toMatchObject({
      user: { id: ME.id, name: ME.displayName, color: ME.avatarColor },
    });
  });

  it('owners get rename and Share; others do not', async () => {
    serve(() => json(200, room('owner')));
    renderRoom();
    expect(await screen.findByRole('button', { name: 'Share' })).toBeTruthy();
    expect(screen.getByTitle('Rename room')).toBeTruthy();
    cleanup();

    serve(() => json(200, room('editor')));
    renderRoom();
    expect(await screen.findByRole('heading', { name: 'Graphs' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.queryByTitle('Rename room')).toBeNull();
  });

  it('viewers see the banner, a disabled language picker and read-only panes', async () => {
    serve(() => json(200, room('viewer')));
    renderRoom();
    expect(await screen.findByText('You are viewing this room')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Language' }).hasAttribute('disabled')).toBe(true);
    setConn({ synced: true, status: 'connected' });
    for (const pane of await screen.findAllByTestId('whiteboard')) {
      expect(pane.dataset.readonly).toBe('true');
    }
  });

  it('a live demotion makes the workspace read-only and tells the user', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    setConn({ synced: true, status: 'connected' });
    expect(screen.queryByText('You are viewing this room')).toBeNull();
    setConn({
      role: 'viewer',
      lastEvent: { type: 'member-updated', userId: ME.id, role: 'viewer' },
    });
    expect(await screen.findByText('You are viewing this room')).toBeTruthy();
    expect(useToasts.getState().items.map((t) => t.title)).toContain(
      'You can now only view this room',
    );
  });

  it('shows the reconnecting banner only after the first sync, and Retry now reconnects', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    setConn({ status: 'reconnecting' });
    expect(screen.queryByText('Reconnecting…')).toBeNull();
    setConn({ synced: true, status: 'offline' });
    expect(await screen.findByText('You are offline')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(conn().retryNow).toHaveBeenCalledTimes(1);
    setConn({ status: 'connected' });
    await waitFor(() => {
      expect(screen.queryByText('You are offline')).toBeNull();
    });
  });

  it('applies a rename from another member to the title', async () => {
    let name = 'Graphs';
    serve(() => json(200, { ...room('editor'), name }));
    renderRoom();
    await screen.findByRole('heading', { name: 'Graphs' });
    // The server has the new name too (the event refetches the room list and the room).
    name = 'Trees';
    setConn({ lastEvent: { type: 'room-renamed', name: 'Trees' } });
    expect(await screen.findByRole('heading', { name: 'Trees' })).toBeTruthy();
    expect(document.title).toBe('Trees · SyncLab');
  });

  it('destroys the connection on unmount', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    cleanup();
    expect(conn().destroy).toHaveBeenCalledTimes(1);
  });
});

describe('RoomPage running code', () => {
  const finished: Execution = {
    jobId: 'job-1',
    roomId: ROOM_ID,
    language: 'python',
    status: 'success',
    ranBy: { id: ME.id, displayName: ME.displayName, avatarColor: ME.avatarColor },
    exitCode: 0,
    stdout: 'it works\n',
    stderr: '',
    truncated: false,
    durationMs: 21,
    message: null,
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  const executeCalls = () =>
    fetchMock.mock.calls.filter(([url]) => url === `/api/rooms/${ROOM_ID}/execute`);

  async function openSynced(role: RoomDetail['role']) {
    serve(() => json(200, room(role)));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    conn().doc.getText('monaco').insert(0, 'print("it works")');
    conn().doc.getMap('meta').set('language', 'python');
    setConn({ synced: true, status: 'connected' });
    await screen.findAllByTestId('code-editor');
  }

  beforeEach(() => {
    executeResponse = () => json(202, { jobId: 'job-1' });
  });

  it('sends the shared code, language and input, and shows the pushed result', async () => {
    await openSynced('editor');
    fireEvent.mouseDown(screen.getAllByRole('tab', { name: 'Input' })[0] as HTMLElement);
    fireEvent.change(
      screen.getAllByRole('textbox', { name: 'Program input (stdin)' })[0] as HTMLElement,
      {
        target: { value: '5' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(executeCalls()).toHaveLength(1);
    });
    const sent = executeCalls()[0]?.[1].body;
    const body = JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;
    expect(body).toEqual({ language: 'python', source: 'print("it works")', stdin: '5' });

    act(() => {
      conn().emit({ type: 'execution', execution: finished });
    });
    expect((await screen.findAllByText('it works')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Success').length).toBeGreaterThan(0);
  });

  it('runs with Ctrl/Cmd+Enter', async () => {
    await openSynced('owner');
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, metaKey: true });
    await waitFor(() => {
      expect(executeCalls()).toHaveLength(1);
    });
  });

  it('tells the user why a run was refused', async () => {
    executeResponse = () =>
      json(409, {
        error: { code: 'run_in_progress', message: 'Your previous run is still going.' },
      });
    await openSynced('editor');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(useToasts.getState().items.map((t) => t.title)).toContain(
        'Your previous run is still going.',
      );
    });
  });

  it('viewers have no Run button and the shortcut does nothing', async () => {
    await openSynced('viewer');
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true, metaKey: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(executeCalls()).toHaveLength(0);
  });
});
