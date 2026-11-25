import type { Role } from '@synclab/shared';
import { useEffect, useState } from 'react';
import type { Awareness } from 'y-protocols/awareness';
import { useStore } from 'zustand';
import type { PresenceUser } from './editor/presence-styles';
import { RoomConnection, type RoomConnectionState } from './room-connection';

/** One RoomConnection per mounted room page; destroyed on unmount or room change. */
export function useRoomConnection(
  roomId: string,
  role: Role,
  selfId: string,
): RoomConnection | null {
  const [conn, setConn] = useState<RoomConnection | null>(null);
  useEffect(() => {
    // Wait until the room membership and the signed-in user are known.
    if (!roomId || !selfId) return;
    const c = new RoomConnection(roomId, role, selfId);
    // The connection is an external resource with its own lifecycle (sockets, timers); creating it in
    // an effect and publishing it through state is the intended pattern here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConn(c);
    return () => {
      c.destroy();
      setConn(null);
    };
    // The initial role only seeds the connection; live role changes arrive over the events socket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, selfId]);
  return conn;
}

const IDLE: RoomConnectionState = {
  status: 'connecting',
  synced: false,
  role: null,
  gone: null,
  lastEvent: null,
};
const idleStore = { getState: () => IDLE, subscribe: () => () => undefined };

export function useConnectionState<T>(
  conn: RoomConnection | null,
  select: (s: RoomConnectionState) => T,
): T {
  // useStore needs a stable store; fall back to a static idle store before the connection exists.
  return useStore((conn?.store ?? idleStore) as RoomConnection['store'], select);
}

export type PresentUser = PresenceUser & { clientIds: number[]; self: boolean };

/** People currently in the room, one entry per user even with several tabs open. */
export function usePresence(awareness: Awareness | null, selfId: string): PresentUser[] {
  const [users, setUsers] = useState<PresentUser[]>([]);
  useEffect(() => {
    if (!awareness) return;
    const compute = () => {
      const byId = new Map<string, PresentUser>();
      for (const [clientId, state] of awareness.getStates()) {
        const user = (state as { user?: PresenceUser }).user;
        if (!user?.id) continue;
        const existing = byId.get(user.id);
        if (existing) existing.clientIds.push(clientId);
        else byId.set(user.id, { ...user, clientIds: [clientId], self: user.id === selfId });
      }
      setUsers(
        [...byId.values()].sort(
          (a, b) => Number(b.self) - Number(a.self) || a.name.localeCompare(b.name),
        ),
      );
    };
    compute();
    awareness.on('change', compute);
    return () => {
      awareness.off('change', compute);
    };
  }, [awareness, selfId]);
  return users;
}

/** Which project file each other person has open, from the `file` field of their awareness state. */
export function useFileViewers(
  awareness: Awareness | null,
  selfId: string,
): Map<string, PresenceUser[]> {
  const [viewers, setViewers] = useState<Map<string, PresenceUser[]>>(() => new Map());
  useEffect(() => {
    if (!awareness) return;
    const compute = () => {
      const byFile = new Map<string, PresenceUser[]>();
      for (const state of awareness.getStates().values()) {
        const { user, file } = state as { user?: PresenceUser; file?: unknown };
        if (!user?.id || user.id === selfId || typeof file !== 'string') continue;
        const list = byFile.get(file) ?? [];
        if (!list.some((u) => u.id === user.id)) list.push(user);
        byFile.set(file, list);
      }
      setViewers(byFile);
    };
    compute();
    awareness.on('change', compute);
    return () => {
      awareness.off('change', compute);
    };
  }, [awareness, selfId]);
  return viewers;
}
