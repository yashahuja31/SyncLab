import type { RoomEvent } from '@synclab/shared';
import type { WebSocket } from 'ws';

export type EventsConnection = { ws: WebSocket; userId: string; roomId: string };

/** Fan-out of JSON room events over `/events/:roomId` connections. */
export class EventsHub {
  private readonly rooms = new Map<string, Set<EventsConnection>>();

  add(conn: EventsConnection): void {
    let set = this.rooms.get(conn.roomId);
    if (!set) {
      set = new Set();
      this.rooms.set(conn.roomId, set);
    }
    set.add(conn);
  }

  remove(conn: EventsConnection): void {
    const set = this.rooms.get(conn.roomId);
    if (!set) return;
    set.delete(conn);
    if (set.size === 0) this.rooms.delete(conn.roomId);
  }

  send(conn: EventsConnection, event: RoomEvent): void {
    if (conn.ws.readyState === conn.ws.OPEN) conn.ws.send(JSON.stringify(event));
  }

  broadcast(roomId: string, event: RoomEvent): void {
    for (const c of this.rooms.get(roomId) ?? []) this.send(c, event);
  }

  connectionsOf(roomId: string, userId?: string): EventsConnection[] {
    const all = [...(this.rooms.get(roomId) ?? [])];
    return userId ? all.filter((c) => c.userId === userId) : all;
  }

  all(): EventsConnection[] {
    return [...this.rooms.values()].flatMap((s) => [...s]);
  }

  roomCount(): number {
    return this.rooms.size;
  }
}
