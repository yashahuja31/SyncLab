import type { Execution, Me, RoomDetail, RoomEvent } from '@synclab/shared';
import { STARTER_TEMPLATES } from '@synclab/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useAuth } from '../api/auth-store';
import { useUi } from '../app/ui-store';
import { TooltipProvider } from '../components/ui/Tooltip';
import { useToasts } from '../lib/toast';
import { createEntry, fileText, readProject } from '../room/files/project';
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
      // The server gives every room a project tree with main.py (see doc-state.ts).
      this.doc.getMap('files').set('main', { kind: 'file', name: 'main.py', parentId: null });
      this.doc.getMap('meta').set('project', true);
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

  it('names the tab after the room, then after the page that replaces it', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    expect(document.title).toBe('Graphs · SyncLab');
    setConn({ gone: 'removed' });
    await screen.findByText('You were removed from this room');
    expect(document.title).toBe('You were removed from this room · SyncLab');
  });

  it('names the tab for a room the user cannot open', async () => {
    serve(() => json(403, { error: { code: 'forbidden', message: 'Not a member.' } }));
    renderRoom();
    await screen.findByText('You do not have access to this room');
    expect(document.title).toBe('You do not have access to this room · SyncLab');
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
    entry: 'main.py',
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
    expect(body).toEqual({
      language: 'python',
      entry: 'main.py',
      source: 'print("it works")',
      files: [],
      stdin: '5',
    });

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

describe('RoomPage project files', () => {
  const executeCalls = () =>
    fetchMock.mock.calls.filter(([url]) => url === `/api/rooms/${ROOM_ID}/execute`);
  const executeBody = async () => {
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => url === `/api/rooms/${ROOM_ID}/execute`)).toBe(
        true,
      );
    });
    const call = fetchMock.mock.calls.find(([url]) => url === `/api/rooms/${ROOM_ID}/execute`);
    const sent = call?.[1].body;
    return JSON.parse(typeof sent === 'string' ? sent : '{}') as Record<string, unknown>;
  };
  const fileRow = (path: string) => {
    const el = document.querySelector<HTMLElement>(`button[data-file-path="${path}"]`);
    if (!el) throw new Error(`no row for ${path}`);
    return el;
  };

  async function openProject(role: RoomDetail['role'] = 'editor') {
    serve(() => json(200, room(role)));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    const doc = conn().doc;
    doc.getText('monaco').insert(0, 'from lib.util import f\nf()');
    const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
    createEntry(doc, { kind: 'file', name: 'util.py', parentId: lib, content: 'def f(): pass' });
    createEntry(doc, { kind: 'file', name: 'tool.js', parentId: null, content: 'console.log(1)' });
    createEntry(doc, { kind: 'file', name: 'notes.md', parentId: null, content: '# notes' });
    setConn({ synced: true, status: 'connected' });
    await screen.findAllByTestId('code-editor');
  }

  it('shows the project tree and sends the whole project with a run', async () => {
    await openProject();
    expect(screen.getByRole('navigation', { name: 'Project files' })).toBeTruthy();
    expect(screen.getByTestId('open-file-path').textContent).toBe('main.py');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await executeBody()).toEqual({
      language: 'python',
      entry: 'main.py',
      source: 'from lib.util import f\nf()',
      files: [
        { path: 'lib/util.py', content: 'def f(): pass' },
        { path: 'notes.md', content: '# notes' },
        { path: 'tool.js', content: 'console.log(1)' },
      ],
      stdin: '',
    });
  });

  it('opens another file, tells others which one, and runs it in its own language', async () => {
    await openProject();
    fireEvent.click(fileRow('tool.js'));
    expect(screen.getByTestId('open-file-path').textContent).toBe('tool.js');
    const toolId = readProject(conn().doc).files.find((f) => f.path === 'tool.js')?.id;
    expect(conn().provider.awareness.getLocalState()?.file).toBe(toolId);
    expect(screen.getByRole('combobox', { name: 'Language' }).textContent).toContain('JavaScript');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await executeBody()).toMatchObject({
      language: 'javascript',
      entry: 'tool.js',
      source: 'console.log(1)',
    });
  });

  it('keeps file and preview tabs open independently of the terminal session', async () => {
    await openProject();
    fireEvent.click(fileRow('tool.js'));
    fireEvent.click(screen.getByRole('button', { name: 'Project terminal' }));
    fetchMock.mockResolvedValueOnce(
      json(200, {
        id: 'demo',
        shellUrl: 'http://shell.localhost:9471/',
        previewUrl: 'http://preview.localhost:9471/',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start terminal' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open project preview' }));
    const preview = screen.getByTitle('Project preview');
    const shell = screen.getByTitle('Terminal shell');
    expect(preview.closest('section')?.getAttribute('aria-label')).toBe('Code editor');
    fireEvent.click(screen.getByRole('button', { name: 'main.py', pressed: false }));
    expect(screen.getByTitle('Project preview')).toBe(preview);
    expect(preview.hasAttribute('hidden')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close main.py' }));
    expect(screen.getByTestId('open-file-path').textContent).toBe('tool.js');
    fireEvent.click(screen.getByRole('button', { name: 'Preview', pressed: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    expect(screen.queryByTitle('Project preview')).toBeNull();
    expect(screen.getByTitle('Terminal shell')).toBe(shell);
    fireEvent.click(screen.getByRole('button', { name: 'Close tool.js' }));
    expect(screen.getByText('Open a file from the file panel.')).toBeTruthy();
  });

  it('keeps running the last program while a non-program file is open', async () => {
    await openProject();
    fireEvent.click(fileRow('tool.js'));
    fireEvent.click(fileRow('notes.md'));
    expect(screen.getByText('Run uses tool.js')).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Language' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(await executeBody()).toMatchObject({ entry: 'tool.js', language: 'javascript' });
  });

  it('remembers the open file and the file panel for next time', async () => {
    await openProject();
    fireEvent.click(fileRow('lib/util.py'));
    expect(localStorage.getItem(`synclab:open-file:${ROOM_ID}`)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hide files' }));
    expect(screen.queryByRole('navigation', { name: 'Project files' })).toBeNull();
    expect(localStorage.getItem('synclab:files-panel')).toBe('closed');
    fireEvent.click(screen.getByRole('button', { name: 'Show files' }));
    expect(screen.getByRole('navigation', { name: 'Project files' })).toBeTruthy();
  });

  it('refuses to run a project with two files at the same path', async () => {
    await openProject();
    act(() => {
      conn().doc.getMap('files').set('dup', { kind: 'file', name: 'tool.js', parentId: null });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(useToasts.getState().items.map((t) => t.title)).toContain(
        'Two files have the path tool.js. Rename one of them.',
      );
    });
    expect(executeCalls()).toHaveLength(0);
  });

  it('says there is nothing to run when the project has no program', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    conn().doc.getMap('files').delete('main');
    createEntry(conn().doc, { kind: 'file', name: 'notes.md', parentId: null, content: 'x' });
    setConn({ synced: true, status: 'connected' });
    await screen.findAllByTestId('code-editor');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect(useToasts.getState().items.map((t) => t.title)).toContain('There is nothing to run');
    expect(executeCalls()).toHaveLength(0);
  });
});

describe('RoomPage project actions', () => {
  const fileRow = (path: string) => {
    const el = document.querySelector<HTMLElement>(`button[data-file-path="${path}"]`);
    if (!el) throw new Error(`no row for ${path}`);
    return el;
  };
  const paths = () => readProject(conn().doc).files.map((f) => f.path);
  const textOf = (path: string) => {
    const doc = conn().doc;
    const entry = readProject(doc).files.find((f) => f.path === path);
    return entry ? fileText(doc, entry.id)?.toJSON() : undefined;
  };
  const toasts = () => useToasts.getState().items;

  /** Downloads go through an object URL and a clicked link; these record both. */
  let downloads: { name: string; blob: Blob }[] = [];
  let pendingBlob: Blob | null = null;
  const realCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const realRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

  beforeEach(() => {
    downloads = [];
    pendingBlob = null;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (blob: Blob) => {
        pendingBlob = blob;
        return 'blob:synclab-test';
      },
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      if (pendingBlob) downloads.push({ name: this.download, blob: pendingBlob });
    });
    // Radix Select scrolls the selected item into view and checks pointer capture.
    Element.prototype.scrollIntoView = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => false);
    Element.prototype.releasePointerCapture = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    if (realCreate) Object.defineProperty(URL, 'createObjectURL', realCreate);
    else Reflect.deleteProperty(URL, 'createObjectURL');
    if (realRevoke) Object.defineProperty(URL, 'revokeObjectURL', realRevoke);
    else Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  const readBlob = (blob: Blob) =>
    new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve(new Uint8Array(reader.result as ArrayBuffer));
      };
      reader.onerror = () => {
        reject(reader.error ?? new Error('could not read the download'));
      };
      reader.readAsArrayBuffer(blob);
    });

  /** Paths and text of a stored ZIP, read through its central directory. */
  function unzip(zip: Uint8Array): [string, string][] {
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.byteLength - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const out: [string, string][] = [];
    const decoder = new TextDecoder();
    for (let i = 0; i < count; i++) {
      const size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      const path = decoder.decode(zip.subarray(at + 46, at + 46 + nameLength));
      const dataStart = local + 30 + view.getUint16(local + 26, true);
      out.push([path, decoder.decode(zip.subarray(dataStart, dataStart + size))]);
      at += 46 + nameLength;
    }
    return out;
  }

  async function openProject(name = 'Graphs', role: RoomDetail['role'] = 'editor') {
    serve(() => json(200, { ...room(role), name }));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    const doc = conn().doc;
    doc.getText('monaco').insert(0, 'print("main")');
    const lib = createEntry(doc, { kind: 'folder', name: 'lib', parentId: null });
    createEntry(doc, { kind: 'file', name: 'util.py', parentId: lib, content: 'def f(): pass' });
    createEntry(doc, { kind: 'file', name: 'tool.js', parentId: null, content: 'console.log(1)' });
    setConn({ synced: true, status: 'connected' });
    await screen.findAllByTestId('code-editor');
  }

  const upload = (files: File[]) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"][multiple]');
    if (!input) throw new Error('no upload input');
    fireEvent.change(input, { target: { files } });
  };

  it('uploads files, replacing one with the same path, and says what was added and skipped', async () => {
    await openProject();
    upload([
      new File(['print("extra")'], 'extra.py'),
      new File(['console.log(2)'], 'tool.js'),
      new File(['x'], 'bad name.py'),
    ]);
    await waitFor(() => {
      expect(toasts().map((t) => t.title)).toContain('Added 2 files');
    });
    expect(toasts().find((t) => t.title === 'Added 2 files')).toMatchObject({
      tone: 'success',
      description: 'Skipped 1: bad name.py (name not allowed)',
    });
    expect(paths()).toEqual(['extra.py', 'lib/util.py', 'main.py', 'tool.js']);
    expect(textOf('extra.py')).toBe('print("extra")');
    expect(textOf('tool.js')).toBe('console.log(2)');
  });

  it('says "1 file" for a single upload, with no skipped note', async () => {
    await openProject();
    upload([new File(['x = 1'], 'one.py')]);
    await waitFor(() => {
      expect(toasts().map((t) => t.title)).toContain('Added 1 file');
    });
    expect(toasts().find((t) => t.title === 'Added 1 file')?.description).toBeUndefined();
  });

  it('reports an upload where every file was skipped, listing the first three', async () => {
    await openProject();
    upload(['a b.py', 'c d.py', 'e f.py', 'g h.py'].map((n) => new File(['x'], n)));
    await waitFor(() => {
      expect(toasts().map((t) => t.title)).toContain('No files were added');
    });
    expect(toasts().find((t) => t.title === 'No files were added')).toMatchObject({
      tone: 'danger',
      description:
        'Skipped 4: a b.py (name not allowed), c d.py (name not allowed), e f.py (name not allowed)…',
    });
    expect(paths()).toEqual(['lib/util.py', 'main.py', 'tool.js']);
  });

  it('downloads the open file from the header', async () => {
    await openProject();
    fireEvent.click(fileRow('tool.js'));
    fireEvent.click(screen.getByRole('button', { name: 'Download tool.js' }));
    expect(downloads.map((d) => d.name)).toEqual(['tool.js']);
    const blob = downloads[0]?.blob;
    expect(blob?.type).toBe('text/plain;charset=utf-8');
    expect(new TextDecoder().decode(await readBlob(blob ?? new Blob()))).toBe('console.log(1)');
  });

  it('downloads the whole project as a zip named after the room', async () => {
    await openProject('C++ & Graphs!');
    fireEvent.click(screen.getByRole('button', { name: 'Download project (.zip)' }));
    expect(downloads.map((d) => d.name)).toEqual(['c-graphs.zip']);
    expect(downloads[0]?.blob.type).toBe('application/zip');
    expect(unzip(await readBlob(downloads[0]?.blob ?? new Blob()))).toEqual([
      ['c-graphs/lib/util.py', 'def f(): pass'],
      ['c-graphs/main.py', 'print("main")'],
      ['c-graphs/tool.js', 'console.log(1)'],
    ]);
  });

  it('names the zip "project" when the room name has no letters or digits', async () => {
    await openProject('!!!');
    fireEvent.click(screen.getByRole('button', { name: 'Download project (.zip)' }));
    expect(downloads.map((d) => d.name)).toEqual(['project.zip']);
    expect(unzip(await readBlob(downloads[0]?.blob ?? new Blob())).map(([p]) => p)).toEqual([
      'project/lib/util.py',
      'project/main.py',
      'project/tool.js',
    ]);
  });

  it('offers both downloads in the command palette, following the open file', async () => {
    await openProject();
    const actions = () => useUi.getState().contextActions;
    expect(actions().map((a) => a.label)).toEqual([
      'Download main.py',
      'Download project (.zip)',
      'Show members',
    ]);
    fireEvent.click(fileRow('tool.js'));
    expect(actions()[0]?.label).toBe('Download tool.js');
    act(() => {
      actions()
        .find((a) => a.id === 'download')
        ?.run();
      actions()
        .find((a) => a.id === 'download-project')
        ?.run();
    });
    expect(downloads.map((d) => d.name)).toEqual(['tool.js', 'graphs.zip']);
    cleanup();
    expect(useUi.getState().contextActions).toEqual([]);
  });

  async function pickLanguage(label: string) {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Language' }), { key: 'Enter' });
    fireEvent.keyDown(await screen.findByRole('option', { name: label }), { key: 'Enter' });
  }

  it('in a one-file room, switches to the language template and back to the earlier code', async () => {
    serve(() => json(200, room('editor')));
    renderRoom();
    await screen.findByRole('status', { name: 'Syncing room' });
    conn().doc.getText('monaco').insert(0, 'print("mine")');
    setConn({ synced: true, status: 'connected' });
    await screen.findAllByTestId('code-editor');

    await pickLanguage('Java');
    await waitFor(() => {
      expect(screen.getByTestId('open-file-path').textContent).toBe('Main.java');
    });
    expect(textOf('Main.java')).toBe(STARTER_TEMPLATES.java);
    await pickLanguage('Python');
    await waitFor(() => {
      expect(screen.getByTestId('open-file-path').textContent).toBe('main.py');
    });
    expect(textOf('main.py')).toBe('print("mine")');
    expect(screen.getByRole('combobox', { name: 'Language' }).textContent).toContain('Python');
  });

  it('in a project with several files, renames the open file extension and runs it as that language', async () => {
    await openProject();
    await pickLanguage('C++');
    await waitFor(() => {
      expect(screen.getByTestId('open-file-path').textContent).toBe('main.cpp');
    });
    expect(paths()).toContain('main.cpp');
    expect(paths()).not.toContain('main.py');
    expect(textOf('main.cpp')).toBe('print("main")');
    expect(screen.getByRole('combobox', { name: 'Language' }).textContent).toContain('C++');
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => url === `/api/rooms/${ROOM_ID}/execute`)).toBe(
        true,
      );
    });
    const call = fetchMock.mock.calls.find(([url]) => url === `/api/rooms/${ROOM_ID}/execute`);
    const sent = call?.[1].body;
    expect(JSON.parse(typeof sent === 'string' ? sent : '{}')).toMatchObject({
      language: 'cpp',
      entry: 'main.cpp',
    });
  });

  it('keeps the name and explains why when the new extension clashes with another file', async () => {
    await openProject();
    act(() => {
      createEntry(conn().doc, { kind: 'file', name: 'main.js', parentId: null });
    });
    await pickLanguage('JavaScript');
    await waitFor(() => {
      expect(toasts().map((t) => t.title)).toContain(
        'There is already a file called main.js at the top level.',
      );
    });
    expect(toasts().at(-1)?.tone).toBe('danger');
    expect(screen.getByTestId('open-file-path').textContent).toBe('main.py');
    expect(paths()).toContain('main.py');
  });

  it('on phones, shows the file panel over the editor and closes it when a file is opened', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await openProject();
    expect(screen.getByRole('radiogroup', { name: 'Show' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Project files' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show files' }));
    const nav = screen.getByRole('navigation', { name: 'Project files' });
    expect(nav.parentElement?.className).toContain('absolute inset-0');
    fireEvent.click(fileRow('tool.js'));
    expect(screen.queryByRole('navigation', { name: 'Project files' })).toBeNull();
    expect(screen.getByTestId('open-file-path').textContent).toBe('tool.js');
    // The phone overlay is not the desktop panel preference.
    expect(localStorage.getItem('synclab:files-panel')).toBeNull();
  });
});
