import { WS_CLOSE } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClientModule from '../api/client';

/* A controllable stand-in for y-websocket's provider. */
type Handler = (...args: unknown[]) => void;
class FakeProvider {
  static last: FakeProvider | null = null;
  params: Record<string, string> = {};
  shouldConnect = false;
  wsconnected = false;
  connects = 0;
  awareness = { setLocalStateField: vi.fn() };
  private handlers = new Map<string, Handler[]>();
  constructor(
    readonly url: string,
    readonly room: string,
  ) {
    FakeProvider.last = this;
  }
  on(event: string, h: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), h]);
  }
  emit(event: string, ...args: unknown[]) {
    for (const h of this.handlers.get(event) ?? []) h(...args);
  }
  connect() {
    this.connects += 1;
    this.shouldConnect = true;
  }
  destroy() {
    this.shouldConnect = false;
  }
}
vi.mock('y-websocket', () => ({ WebsocketProvider: FakeProvider }));

/* A controllable stand-in for the browser WebSocket used by the events channel. */
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 1;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.readyState = 3;
  }
  static CLOSED = 3;
}

const apiMock = vi.fn();
vi.mock('../api/client', async (orig) => {
  const real = await orig<typeof ClientModule>();
  return { ...real, api: (...args: unknown[]) => apiMock(...args) as unknown };
});

const { ApiError } = await import('../api/client');
const { RoomConnection } = await import('./room-connection');

const ROOM = '00000000-0000-4000-8000-0000000000aa';
const SELF = '00000000-0000-4000-8000-000000000001';
let tickets = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  FakeSocket.all = [];
  tickets = 0;
  apiMock.mockReset();
  apiMock.mockImplementation(() =>
    Promise.resolve({ ticket: `t${String(++tickets)}`, expiresIn: 30 }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open() {
  const conn = new RoomConnection(ROOM, 'editor', SELF);
  await vi.advanceTimersByTimeAsync(0);
  const provider = FakeProvider.last;
  if (!provider) throw new Error('no provider');
  return { conn, provider };
}

describe('RoomConnection', () => {
  it('connects both channels with their own single-use tickets', async () => {
    const { provider } = await open();
    expect(provider.connects).toBe(1);
    expect(provider.params.ticket).toMatch(/^t\d$/);
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0]?.url).toContain(`/events/${ROOM}?ticket=`);
    expect(new Set([provider.params.ticket, FakeSocket.all[0]?.url.split('ticket=')[1]]).size).toBe(
      2,
    );
  });

  it('reports connected and synced', async () => {
    const { conn, provider } = await open();
    provider.emit('status', { status: 'connected' });
    provider.emit('sync', true);
    expect(conn.store.getState()).toMatchObject({ status: 'connected', synced: true });
  });

  it('reconnects with a fresh ticket and backoff after an unexpected close', async () => {
    const { conn, provider } = await open();
    const first = provider.params.ticket;
    provider.emit('connection-close', { code: 1006 });
    expect(provider.shouldConnect).toBe(false);
    expect(conn.store.getState().status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(499);
    expect(provider.connects).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(provider.connects).toBe(2);
    expect(provider.params.ticket).not.toBe(first);
  });

  it('treats 4403 as removal and 4404 as deletion, without reconnecting', async () => {
    const removed = await open();
    removed.provider.emit('connection-close', { code: WS_CLOSE.forbidden });
    expect(removed.conn.store.getState().gone).toBe('removed');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(removed.provider.connects).toBe(1);

    const deleted = await open();
    FakeSocket.all.at(-1)?.onclose?.({ code: WS_CLOSE.roomDeleted });
    expect(deleted.conn.store.getState().gone).toBe('deleted');
  });

  it('maps ticket errors to removed, forbidden and deleted', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(403, 'not_a_member', 'x'));
    const a = await open();
    expect(a.conn.store.getState().gone).toBe('removed');

    apiMock.mockRejectedValueOnce(new ApiError(404, 'room_not_found', 'x'));
    const b = await open();
    expect(b.conn.store.getState().gone).toBe('deleted');
  });

  it('applies live role changes and removal for this user from room events', async () => {
    const { conn } = await open();
    const socket = FakeSocket.all.at(-1);
    socket?.onmessage?.({
      data: JSON.stringify({ type: 'member-updated', userId: SELF, role: 'viewer' }),
    });
    expect(conn.store.getState().role).toBe('viewer');
    socket?.onmessage?.({
      data: JSON.stringify({
        type: 'member-updated',
        userId: '00000000-0000-4000-8000-000000000002',
        role: 'editor',
      }),
    });
    expect(conn.store.getState().role).toBe('viewer');
    socket?.onmessage?.({ data: JSON.stringify({ type: 'member-removed', userId: SELF }) });
    expect(conn.store.getState().gone).toBe('removed');
  });

  it('ignores malformed events', async () => {
    const { conn } = await open();
    FakeSocket.all.at(-1)?.onmessage?.({ data: 'not json' });
    FakeSocket.all.at(-1)?.onmessage?.({ data: JSON.stringify({ type: 'nope' }) });
    expect(conn.store.getState().lastEvent).toBeNull();
  });

  it('delivers every event to listeners, keeping run results out of lastEvent', async () => {
    const { conn } = await open();
    const seen: string[] = [];
    const stop = conn.onEvent((e) => seen.push(e.type));
    const socket = FakeSocket.all.at(-1);
    const execution = {
      jobId: 'job-1',
      roomId: ROOM,
      language: 'python',
      entry: 'main.py',
      status: 'queued',
      ranBy: { id: SELF, displayName: 'Ada', avatarColor: 1 },
      exitCode: null,
      stdout: '',
      stderr: '',
      truncated: false,
      durationMs: null,
      message: null,
      createdAt: '2026-11-25T10:00:00.000Z',
      finishedAt: null,
    };
    socket?.onmessage?.({ data: JSON.stringify({ type: 'execution', execution }) });
    socket?.onmessage?.({ data: JSON.stringify({ type: 'room-renamed', name: 'New' }) });
    expect(seen).toEqual(['execution', 'room-renamed']);
    expect(conn.store.getState().lastEvent).toEqual({ type: 'room-renamed', name: 'New' });
    stop();
    socket?.onmessage?.({ data: JSON.stringify({ type: 'room-renamed', name: 'Again' }) });
    expect(seen).toHaveLength(2);
  });

  it('retryNow skips the backoff wait', async () => {
    const { conn, provider } = await open();
    provider.emit('connection-close', { code: 1006 });
    conn.retryNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(provider.connects).toBe(2);
  });

  it('stops reconnecting once destroyed', async () => {
    const { conn, provider } = await open();
    provider.emit('connection-close', { code: 1006 });
    conn.destroy();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(provider.connects).toBe(1);
  });
});
