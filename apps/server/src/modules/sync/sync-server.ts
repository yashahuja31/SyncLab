import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WS_CLOSE } from '@synclab/shared';
import type { FastifyBaseLogger } from 'fastify';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import type { Config } from '../../config.js';
import type { ControlBus, ControlEvent } from '../../lib/control-bus.js';
import type { Db } from '../../lib/db.js';
import type { EventsConnection } from './events-hub.js';
import { EventsHub } from './events-hub.js';
import type { YjsPersistence } from './persistence.js';
import { SharedRoom, type SyncConnection } from './shared-room.js';
import type { TicketStore } from './tickets.js';

const PATH_PATTERN = /^\/(ws|events)\/([0-9a-f-]{36})$/i;
const HEARTBEAT_MS = 30_000;
const AUTH_TIMEOUT_MS = 5_000;

type Channel = 'ws' | 'events';

type Authorized = {
  userId: string;
  roomId: string;
  role: SyncConnection['role'];
  identity: SyncConnection['identity'];
};

export type SyncStats = {
  activeRooms: number;
  syncConnections: number;
  eventsConnections: number;
};

function toUint8(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function socketIsOpen(ws: WebSocket): boolean {
  return ws.readyState === ws.OPEN;
}

/** Token bucket allowing `ratePerSec` messages per second with a burst of twice that. */
class RateLimiter {
  private tokens: number;
  private last = Date.now();
  constructor(private readonly ratePerSec: number) {
    this.tokens = ratePerSec * 2;
  }
  take(): boolean {
    const now = Date.now();
    this.tokens = Math.min(
      this.ratePerSec * 2,
      this.tokens + ((now - this.last) / 1000) * this.ratePerSec,
    );
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/**
 * WebSocket entry point for `/ws/:roomId` (Yjs sync + awareness) and `/events/:roomId` (JSON room
 * events). Both authenticate with a single-use ticket, re-check membership in Postgres, and are
 * updated or closed immediately when the control bus reports role changes, removals or deletion.
 */
export class SyncServer {
  readonly events = new EventsHub();
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, SharedRoom>();
  private readonly loading = new Map<string, Promise<SharedRoom | null>>();
  private readonly evictTimers = new Map<string, NodeJS.Timeout>();
  private readonly userConnections = new Map<string, number>();
  private readonly alive = new WeakSet<WebSocket>();
  private readonly heartbeat: NodeJS.Timeout;
  private readonly unsubscribe: () => void;
  private closing = false;

  constructor(
    private readonly deps: {
      config: Config;
      db: Db;
      tickets: TicketStore;
      persistence: YjsPersistence;
      bus: ControlBus;
      log: FastifyBaseLogger;
    },
  ) {
    // Hard cap above the configured limit so oversize messages reach our handler and get a
    // descriptive close code instead of ws's generic 1009.
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: deps.config.limits.maxYjsUpdateBytes * 2,
    });
    this.unsubscribe = deps.bus.subscribe((e) => {
      this.onControlEvent(e);
    });
    this.heartbeat = setInterval(() => {
      this.sweep();
    }, HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      this.handleUpgrade(req, socket, head);
    });
  }

  stats(): SyncStats {
    let syncConnections = 0;
    for (const r of this.rooms.values()) syncConnections += r.connections.size;
    return {
      activeRooms: this.rooms.size,
      syncConnections,
      eventsConnections: this.events.all().length,
    };
  }

  /** Room currently held in memory (tests use this to inspect server state). */
  room(roomId: string): SharedRoom | undefined {
    return this.rooms.get(roomId);
  }

  /** Close every connection with 4503, persist every document and stop timers. */
  async shutdown(): Promise<void> {
    this.closing = true;
    clearInterval(this.heartbeat);
    this.unsubscribe();
    for (const ws of this.wss.clients) ws.close(WS_CLOSE.serverShutdown, 'Server restarting');
    for (const t of this.evictTimers.values()) clearTimeout(t);
    this.evictTimers.clear();
    await Promise.allSettled([...this.loading.values()]);
    await Promise.allSettled(
      [...this.rooms.values()].map(async (room) => {
        await room.persistNow();
        room.destroy();
      }),
    );
    this.rooms.clear();
    this.wss.close();
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const match = PATH_PATTERN.exec(url.pathname);
    if (!match || this.closing) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const channel = match[1] as Channel;
    const roomId = (match[2] ?? '').toLowerCase();
    const ticket = url.searchParams.get('ticket') ?? '';
    // Browsers cannot read HTTP status codes from a failed upgrade, so the upgrade always
    // completes and authorization failures are reported with 44xx close codes.
    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.accept(ws, channel, roomId, ticket);
    });
  }

  private async accept(
    ws: WebSocket,
    channel: Channel,
    roomId: string,
    ticket: string,
  ): Promise<void> {
    const buffered: Uint8Array[] = [];
    let bufferedBytes = 0;
    const bufferMessage = (data: RawData) => {
      const message = toUint8(data);
      const maxMessageBytes = this.deps.config.limits.maxYjsUpdateBytes;
      // Authorization and room loading are asynchronous. Cap messages received during both so a
      // client cannot grow memory without limit before the normal per-connection rate limiter.
      if (
        message.byteLength > maxMessageBytes ||
        bufferedBytes + message.byteLength > maxMessageBytes * 2
      ) {
        ws.close(WS_CLOSE.messageTooLarge, 'Too much data while connecting');
        return;
      }
      buffered.push(message);
      bufferedBytes += message.byteLength;
    };
    if (channel === 'ws') {
      ws.on('message', bufferMessage);
      ws.once('close', () => ws.off('message', bufferMessage));
    }
    const authTimer = setTimeout(() => {
      ws.close(WS_CLOSE.unauthenticated, 'Authentication timed out');
    }, AUTH_TIMEOUT_MS);

    let auth: Authorized;
    try {
      const result = await this.authorize(roomId, ticket);
      if ('close' in result) {
        ws.close(result.close, result.reason);
        return;
      }
      auth = result;
    } catch (err) {
      this.deps.log.error({ err, roomId }, 'websocket authorization failed');
      ws.close(1011, 'Internal error');
      return;
    } finally {
      clearTimeout(authTimer);
    }
    if (ws.readyState !== ws.OPEN) return;

    const count = this.userConnections.get(auth.userId) ?? 0;
    if (count >= this.deps.config.limits.maxConnectionsPerUser) {
      ws.close(
        WS_CLOSE.tooManyConnections,
        'Too many open connections. Close another tab and retry.',
      );
      return;
    }
    this.userConnections.set(auth.userId, count + 1);
    ws.once('close', () => {
      this.releaseUser(auth.userId);
    });
    this.alive.add(ws);
    ws.on('pong', () => this.alive.add(ws));

    if (channel === 'events') {
      this.acceptEvents(ws, auth);
    } else {
      // Keep buffering while the room loads: clients send sync step 1 as soon as the socket opens,
      // and a message dropped here would leave them without the document.
      await this.acceptSync(ws, auth, buffered, () => ws.off('message', bufferMessage));
    }
  }

  private async authorize(
    roomId: string,
    ticketValue: string,
  ): Promise<Authorized | { close: number; reason: string }> {
    const ticket = await this.deps.tickets.redeem(ticketValue);
    if (!ticket)
      return { close: WS_CLOSE.unauthenticated, reason: 'Missing, expired or used ticket' };
    if (ticket.roomId !== roomId)
      return { close: WS_CLOSE.forbidden, reason: 'Ticket is for another room' };
    const member = await this.deps.db.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId: ticket.userId } },
      select: { role: true, user: { select: { displayName: true, avatarColor: true } } },
    });
    if (!member) {
      const exists = await this.deps.db.room.count({ where: { id: roomId } });
      return exists
        ? { close: WS_CLOSE.forbidden, reason: 'Not a member of this room' }
        : { close: WS_CLOSE.roomDeleted, reason: 'Room deleted' };
    }
    return {
      userId: ticket.userId,
      roomId,
      role: member.role,
      identity: {
        id: ticket.userId,
        name: member.user.displayName,
        color: member.user.avatarColor,
      },
    };
  }

  private acceptEvents(ws: WebSocket, auth: Authorized): void {
    const conn: EventsConnection = { ws, userId: auth.userId, roomId: auth.roomId };
    this.events.add(conn);
    this.events.send(conn, {
      type: 'hello',
      roomId: auth.roomId,
      userId: auth.userId,
      role: auth.role,
    });
    // Clients never need to send on this channel; anything received is ignored.
    ws.on('close', () => {
      this.events.remove(conn);
    });
  }

  private async acceptSync(
    ws: WebSocket,
    auth: Authorized,
    buffered: Uint8Array[],
    stopBuffering: () => void,
  ): Promise<void> {
    let room: SharedRoom | null;
    try {
      room = await this.getRoom(auth.roomId);
    } catch (err) {
      stopBuffering();
      this.deps.log.error({ err, roomId: auth.roomId }, 'could not load room for websocket');
      if (ws.readyState === ws.OPEN) ws.close(1011, 'Could not load room');
      return;
    }
    if (!room) {
      stopBuffering();
      ws.close(WS_CLOSE.roomDeleted, 'Room deleted');
      return;
    }
    if (ws.readyState !== ws.OPEN) {
      this.scheduleEvictionIfIdle(room);
      return;
    }
    const conn: SyncConnection = {
      ws,
      userId: auth.userId,
      role: auth.role,
      identity: auth.identity,
      active: false,
      awarenessIds: new Set(),
      droppedWrites: 0,
    };
    const limiter = new RateLimiter(this.deps.config.limits.wsMaxMessagesPerSec);
    const onMessage = (data: Uint8Array) => {
      if (data.byteLength > this.deps.config.limits.maxYjsUpdateBytes) {
        ws.close(WS_CLOSE.messageTooLarge, 'Update too large');
        return;
      }
      if (!limiter.take()) {
        ws.close(WS_CLOSE.tooManyConnections, 'Too many messages');
        return;
      }
      try {
        room.handleMessage(conn, data);
      } catch (err) {
        this.deps.log.warn({ err, roomId: auth.roomId }, 'malformed websocket message');
        ws.close(1003, 'Malformed message');
      }
    };
    room.addConnection(conn, true);
    ws.once('close', () => {
      room.removeConnection(conn);
      this.scheduleEvictionIfIdle(room);
    });

    // A member can be demoted, removed, or have the room deleted while the document is loading.
    // Attach a silent provisional connection first so control events cannot be missed, then
    // recheck the committed membership before sending any document state to the client.
    let member: {
      role: SyncConnection['role'];
      user: { displayName: string; avatarColor: number };
    } | null;
    let roomExists: boolean;
    try {
      member = await this.deps.db.roomMember.findUnique({
        where: { roomId_userId: { roomId: auth.roomId, userId: auth.userId } },
        select: { role: true, user: { select: { displayName: true, avatarColor: true } } },
      });
      roomExists =
        member !== null || (await this.deps.db.room.count({ where: { id: auth.roomId } })) > 0;
    } catch (err) {
      stopBuffering();
      this.deps.log.error({ err, roomId: auth.roomId }, 'could not recheck websocket membership');
      if (socketIsOpen(ws)) ws.close(1011, 'Could not verify room membership');
      return;
    }
    if (!socketIsOpen(ws)) {
      stopBuffering();
      return;
    }
    if (!member) {
      stopBuffering();
      ws.close(
        roomExists ? WS_CLOSE.forbidden : WS_CLOSE.roomDeleted,
        roomExists ? 'Not a member of this room' : 'Room deleted',
      );
      return;
    }
    conn.role = member.role;
    conn.identity = {
      id: auth.userId,
      name: member.user.displayName,
      color: member.user.avatarColor,
    };
    stopBuffering();
    room.sendInitialState(conn);
    for (const data of buffered) onMessage(data);
    ws.on('message', (data) => {
      onMessage(toUint8(data));
    });
  }

  private async getRoom(roomId: string): Promise<SharedRoom | null> {
    const timer = this.evictTimers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.evictTimers.delete(roomId);
    }
    const existing = this.rooms.get(roomId);
    if (existing) return existing;
    let pending = this.loading.get(roomId);
    if (!pending) {
      pending = (async () => {
        const loaded = await this.deps.persistence.load(roomId);
        if (!loaded) return null;
        const room = new SharedRoom(
          roomId,
          loaded.doc,
          this.deps.persistence,
          {
            maxShapes: this.deps.config.limits.maxShapesPerRoom,
            maxFiles: this.deps.config.limits.maxFilesPerRoom,
            compactEveryUpdates: this.deps.config.yjs.compactEveryUpdates,
            compactDebounceMs: this.deps.config.yjs.compactDebounceMs,
          },
          this.deps.log,
          loaded.updatesSinceSnapshot,
        );
        this.rooms.set(roomId, room);
        return room;
      })().finally(() => this.loading.delete(roomId));
      this.loading.set(roomId, pending);
    }
    return pending;
  }

  /** Persist and drop a room from memory once nobody has been connected for the idle interval. */
  private scheduleEvictionIfIdle(room: SharedRoom): void {
    if (room.connections.size > 0 || this.closing || this.evictTimers.has(room.roomId)) return;
    const timer = setTimeout(() => {
      this.evictTimers.delete(room.roomId);
      if (room.connections.size > 0 || this.rooms.get(room.roomId) !== room) return;
      void room
        .persistNow()
        .catch((err: unknown) => {
          this.deps.log.error({ err, roomId: room.roomId }, 'persist before eviction failed');
        })
        .finally(() => {
          if (room.connections.size === 0 && this.rooms.get(room.roomId) === room) {
            this.rooms.delete(room.roomId);
            room.destroy();
          }
        });
    }, this.deps.config.yjs.idleEvictMs);
    timer.unref();
    this.evictTimers.set(room.roomId, timer);
  }

  private releaseUser(userId: string): void {
    const n = (this.userConnections.get(userId) ?? 1) - 1;
    if (n <= 0) this.userConnections.delete(userId);
    else this.userConnections.set(userId, n);
  }

  private onControlEvent(e: ControlEvent): void {
    const room = this.rooms.get(e.roomId);
    switch (e.type) {
      case 'member-updated':
        room?.setRole(e.userId, e.role);
        this.events.broadcast(e.roomId, { type: 'member-updated', userId: e.userId, role: e.role });
        return;
      case 'member-removed':
        this.events.broadcast(e.roomId, { type: 'member-removed', userId: e.userId });
        for (const c of room?.connectionsOf(e.userId) ?? [])
          c.ws.close(WS_CLOSE.forbidden, 'Removed from room');
        for (const c of this.events.connectionsOf(e.roomId, e.userId))
          c.ws.close(WS_CLOSE.forbidden, 'Removed from room');
        return;
      case 'member-joined':
        this.events.broadcast(e.roomId, { type: 'member-joined', userId: e.userId });
        return;
      case 'room-renamed':
        this.events.broadcast(e.roomId, { type: 'room-renamed', name: e.name });
        return;
      case 'room-deleted':
        this.events.broadcast(e.roomId, { type: 'room-deleted' });
        for (const c of this.events.connectionsOf(e.roomId))
          c.ws.close(WS_CLOSE.roomDeleted, 'Room deleted');
        if (room) {
          for (const c of room.connections) c.ws.close(WS_CLOSE.roomDeleted, 'Room deleted');
          this.rooms.delete(e.roomId);
          this.deps.persistence.drop(e.roomId);
          room.destroy();
        }
        return;
    }
  }

  private sweep(): void {
    for (const ws of this.wss.clients) {
      if (!this.alive.has(ws)) {
        ws.terminate();
        continue;
      }
      this.alive.delete(ws);
      ws.ping();
    }
  }
}
