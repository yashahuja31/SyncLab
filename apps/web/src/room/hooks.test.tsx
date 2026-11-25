import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';

type Created = { roomId: string; role: string; selfId: string; destroy: ReturnType<typeof vi.fn> };
const created = vi.hoisted(() => [] as Created[]);

// The real RoomConnection opens sockets; this records how the hook manages its lifecycle.
vi.mock('./room-connection', () => ({
  RoomConnection: class {
    readonly destroy = vi.fn();
    constructor(
      readonly roomId: string,
      readonly role: string,
      readonly selfId: string,
    ) {
      created.push(this);
    }
  },
}));

const { useFileViewers, usePresence, useRoomConnection } = await import('./hooks');

/** A remote tab: its own awareness, whose state is copied into `local` like the provider does. */
function remote(local: Awareness, user: { id: string; name: string; color: number } | null) {
  const aw = new Awareness(new Y.Doc());
  aw.setLocalState(user ? { user } : { cursor: null });
  applyAwarenessUpdate(local, encodeAwarenessUpdate(aw, [aw.clientID]), 'remote');
  return aw;
}

let local: Awareness;
beforeEach(() => {
  created.length = 0;
  local = new Awareness(new Y.Doc());
});
afterEach(() => {
  cleanup();
  local.destroy();
});

describe('usePresence', () => {
  it('returns nothing without an awareness', () => {
    const { result } = renderHook(() => usePresence(null, 'me'));
    expect(result.current).toEqual([]);
  });

  it('lists one entry per user, self first, others by name, ignoring states without a user', () => {
    local.setLocalStateField('user', { id: 'me', name: 'Zed', color: 1 });
    const graceTab1 = remote(local, { id: 'g', name: 'Grace', color: 2 });
    const graceTab2 = remote(local, { id: 'g', name: 'Grace', color: 2 });
    remote(local, { id: 'a', name: 'Ada', color: 3 });
    remote(local, null);
    const { result } = renderHook(() => usePresence(local, 'me'));
    expect(result.current.map((u) => [u.id, u.self])).toEqual([
      ['me', true],
      ['a', false],
      ['g', false],
    ]);
    const grace = result.current.find((u) => u.id === 'g');
    expect(grace?.clientIds.sort()).toEqual([graceTab1.clientID, graceTab2.clientID].sort());
  });

  it('updates when someone joins or leaves', () => {
    local.setLocalStateField('user', { id: 'me', name: 'Me', color: 0 });
    const { result } = renderHook(() => usePresence(local, 'me'));
    expect(result.current).toHaveLength(1);
    let ada!: Awareness;
    act(() => {
      ada = remote(local, { id: 'a', name: 'Ada', color: 3 });
    });
    expect(result.current.map((u) => u.id)).toEqual(['me', 'a']);
    act(() => {
      removeAwarenessStates(local, [ada.clientID], 'remote');
    });
    expect(result.current.map((u) => u.id)).toEqual(['me']);
  });

  it('marks another tab of the same user as self', () => {
    remote(local, { id: 'me', name: 'Me', color: 0 });
    const { result } = renderHook(() => usePresence(local, 'me'));
    expect(result.current).toMatchObject([{ id: 'me', self: true }]);
  });

  it('stops listening after unmount', () => {
    const off = vi.spyOn(local, 'off');
    const { unmount } = renderHook(() => usePresence(local, 'me'));
    unmount();
    expect(off).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('useFileViewers', () => {
  /** A remote tab with any awareness state, copied into `local` like the provider does. */
  function remoteState(state: Record<string, unknown>) {
    const aw = new Awareness(new Y.Doc());
    aw.setLocalState(state);
    applyAwarenessUpdate(local, encodeAwarenessUpdate(aw, [aw.clientID]), 'remote');
    return aw;
  }
  const ada = { id: 'a', name: 'Ada', color: 3 };
  const grace = { id: 'g', name: 'Grace', color: 2 };
  const ids = (m: Map<string, { id: string }[]>) =>
    Object.fromEntries([...m].map(([file, users]) => [file, users.map((u) => u.id)]));

  it('returns an empty map without an awareness', () => {
    const { result } = renderHook(() => useFileViewers(null, 'me'));
    expect(result.current.size).toBe(0);
  });

  it('groups other people by open file, once per user, skipping me and states without a file', () => {
    local.setLocalState({ user: { id: 'me', name: 'Me', color: 0 }, file: 'main' });
    remoteState({ user: { id: 'me', name: 'Me', color: 0 }, file: 'f_util' }); // my other tab
    remoteState({ user: ada, file: 'main' });
    remoteState({ user: ada, file: 'main' }); // Ada's second tab, same file
    remoteState({ user: grace, file: 'main' });
    remoteState({ user: { id: 'z', name: 'Zed', color: 1 } }); // no file yet
    remoteState({ user: { id: 'n', name: 'Nul', color: 4 }, file: null }); // nothing open
    remoteState({ file: 'f_util' }); // no user
    const { result } = renderHook(() => useFileViewers(local, 'me'));
    expect(ids(result.current)).toEqual({ main: ['a', 'g'] });
  });

  it('lists a person under each file their tabs have open', () => {
    remoteState({ user: ada, file: 'main' });
    remoteState({ user: ada, file: 'f_util' });
    const { result } = renderHook(() => useFileViewers(local, 'me'));
    expect(ids(result.current)).toEqual({ main: ['a'], f_util: ['a'] });
  });

  it('follows people as they switch files and leave', () => {
    const { result } = renderHook(() => useFileViewers(local, 'me'));
    expect(result.current.size).toBe(0);
    let tab!: Awareness;
    act(() => {
      tab = remoteState({ user: ada, file: 'main' });
    });
    expect(ids(result.current)).toEqual({ main: ['a'] });
    act(() => {
      tab.setLocalStateField('file', 'f_util');
      applyAwarenessUpdate(local, encodeAwarenessUpdate(tab, [tab.clientID]), 'remote');
    });
    expect(ids(result.current)).toEqual({ f_util: ['a'] });
    act(() => {
      removeAwarenessStates(local, [tab.clientID], 'remote');
    });
    expect(result.current.size).toBe(0);
  });

  it('stops listening after unmount', () => {
    const off = vi.spyOn(local, 'off');
    const { unmount } = renderHook(() => useFileViewers(local, 'me'));
    unmount();
    expect(off).toHaveBeenCalledWith('change', expect.any(Function));
  });
});

describe('useRoomConnection', () => {
  it('does not connect until both the room and the user are known', () => {
    const { result, rerender } = renderHook(
      ({ roomId, selfId }: { roomId: string; selfId: string }) =>
        useRoomConnection(roomId, 'editor', selfId),
      { initialProps: { roomId: '', selfId: 'me' } },
    );
    expect(result.current).toBeNull();
    rerender({ roomId: 'room-1', selfId: '' });
    expect(result.current).toBeNull();
    expect(created).toHaveLength(0);
    rerender({ roomId: 'room-1', selfId: 'me' });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ roomId: 'room-1', role: 'editor', selfId: 'me' });
    expect(result.current).toBe(created[0]);
  });

  it('keeps the connection when only the role changes, and replaces it for another room', () => {
    const { result, rerender, unmount } = renderHook(
      ({ roomId, role }: { roomId: string; role: 'editor' | 'viewer' }) =>
        useRoomConnection(roomId, role, 'me'),
      { initialProps: { roomId: 'room-1', role: 'editor' as 'editor' | 'viewer' } },
    );
    const first = result.current;
    rerender({ roomId: 'room-1', role: 'viewer' });
    expect(created).toHaveLength(1);
    expect(result.current).toBe(first);

    rerender({ roomId: 'room-2', role: 'viewer' });
    expect(created).toHaveLength(2);
    expect(created[0]?.destroy).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(created[1]);

    unmount();
    expect(created[1]?.destroy).toHaveBeenCalledTimes(1);
  });
});
