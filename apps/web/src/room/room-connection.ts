import type { Role, RoomEvent, WsTicketResponse } from '@synclab/shared';
import { RoomEventSchema, WS_CLOSE } from '@synclab/shared';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { api, ApiError } from '../api/client';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';
/** Why the room is no longer available to this user, if it is not. */
export type RoomGoneReason = 'removed' | 'deleted' | 'forbidden';

export type RoomConnectionState = {
  status: ConnectionStatus;
  /** True once the first full sync with the server finished. */
  synced: boolean;
  /** Live role, updated immediately when the owner changes it. */
  role: Role | null;
  gone: RoomGoneReason | null;
  /** Last room event, for toasts and cache invalidation. */
  lastEvent: RoomEvent | null;
};

const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000, 15_000];

function wsBase(): string {
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}`;
}

async function ticket(roomId: string): Promise<string> {
  const res = await api<WsTicketResponse>(`/api/rooms/${roomId}/ws-ticket`, { method: 'POST', body: {} });
  return res.ticket;
}

/**
 * Owns the Yjs document and both sockets for one room.
 *
 * Tickets are single use, so y-websocket's own reconnect (which reuses the URL) is disabled: on every
 * close this class decides what happened from the close code, fetches a fresh ticket and reconnects
 * with exponential backoff. Edits made while disconnected stay in the local document and are sent by
 * the sync protocol on reconnect.
 */
export class RoomConnection {
  readonly doc = new Y.Doc();
  readonly provider: WebsocketProvider;
  readonly store: StoreApi<RoomConnectionState>;
  private events: WebSocket | null = null;
  private syncAttempt = 0;
  private eventsAttempt = 0;
  private syncTimer: number | undefined;
  private eventsTimer: number | undefined;
  private destroyed = false;
  private readonly listeners = new Set<(event: RoomEvent) => void>();

  constructor(
    readonly roomId: string,
    initialRole: Role,
    private readonly selfId: string,
  ) {
    this.store = createStore<RoomConnectionState>(() => ({
      status: 'connecting',
      synced: false,
      role: initialRole,
      gone: null,
      lastEvent: null,
    }));
    this.provider = new WebsocketProvider(`${wsBase()}/ws`, roomId, this.doc, {
      connect: false,
      disableBc: true,
      params: {},
    });
    this.provider.on('status', ({ status }: { status: string }) => {
      if (status === 'connected') {
        this.syncAttempt = 0;
        this.set({ status: 'connected' });
      }
    });
    this.provider.on('sync', (synced: boolean) => {
      if (synced) this.set({ synced: true });
    });
    this.provider.on('connection-close', (event: CloseEvent | null) => {
      // Stop y-websocket from reusing the spent ticket; we reconnect ourselves.
      this.provider.shouldConnect = false;
      this.onClose(event?.code ?? 1006, 'sync');
    });
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    void this.connectSync();
    void this.connectEvents();
  }

  private isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    this.destroyed = true;
    window.clearTimeout(this.syncTimer);
    window.clearTimeout(this.eventsTimer);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.onOffline);
    this.listeners.clear();
    this.events?.close();
    this.provider.destroy();
    this.doc.destroy();
  }

  /**
   * Receive every room event as it arrives (the store's `lastEvent` can skip events that land in
   * the same tick). Returns the unsubscribe function.
   */
  onEvent(listener: (event: RoomEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Reconnect immediately (e.g. the "Retry now" button). */
  retryNow(): void {
    this.syncAttempt = 0;
    this.eventsAttempt = 0;
    window.clearTimeout(this.syncTimer);
    window.clearTimeout(this.eventsTimer);
    if (!this.provider.wsconnected) void this.connectSync();
    if (!this.events || this.events.readyState === WebSocket.CLOSED) void this.connectEvents();
  }

  private set(patch: Partial<RoomConnectionState>): void {
    this.store.setState(patch);
  }

  private readonly onOnline = () => {
    this.retryNow();
  };

  private readonly onOffline = () => {
    this.set({ status: 'offline' });
  };

  private async connectSync(): Promise<void> {
    if (this.destroyed || this.store.getState().gone) return;
    try {
      const t = await ticket(this.roomId);
      // The page may have closed the room while the ticket request was in flight.
      if (this.isDestroyed()) return;
      this.provider.params = { ticket: t };
      this.provider.connect();
    } catch (err) {
      this.onTicketError(err, 'sync');
    }
  }

  private async connectEvents(): Promise<void> {
    if (this.destroyed || this.store.getState().gone) return;
    try {
      const t = await ticket(this.roomId);
      // The page may have closed the room while the ticket request was in flight.
      if (this.isDestroyed()) return;
      const ws = new WebSocket(`${wsBase()}/events/${this.roomId}?ticket=${encodeURIComponent(t)}`);
      this.events = ws;
      ws.onmessage = (msg) => {
        this.eventsAttempt = 0;
        this.handleEvent(msg.data);
      };
      ws.onclose = (e) => {
        if (this.events === ws) this.onClose(e.code, 'events');
      };
    } catch (err) {
      this.onTicketError(err, 'events');
    }
  }

  private onTicketError(err: unknown, channel: 'sync' | 'events'): void {
    if (err instanceof ApiError && err.status === 403) {
      this.set({ gone: err.code === 'not_a_member' ? 'removed' : 'forbidden' });
      return;
    }
    if (err instanceof ApiError && err.status === 404) {
      this.set({ gone: 'deleted' });
      return;
    }
    this.scheduleReconnect(channel);
  }

  private onClose(code: number, channel: 'sync' | 'events'): void {
    if (this.destroyed) return;
    if (code === WS_CLOSE.forbidden) {
      this.set({ gone: 'removed' });
      return;
    }
    if (code === WS_CLOSE.roomDeleted) {
      this.set({ gone: 'deleted' });
      return;
    }
    if (channel === 'sync') {
      this.set({ status: navigator.onLine ? 'reconnecting' : 'offline' });
    }
    this.scheduleReconnect(channel);
  }

  private scheduleReconnect(channel: 'sync' | 'events'): void {
    if (this.destroyed || this.store.getState().gone) return;
    if (channel === 'sync') {
      const delay = BACKOFF_MS[Math.min(this.syncAttempt++, BACKOFF_MS.length - 1)] ?? 15_000;
      window.clearTimeout(this.syncTimer);
      this.syncTimer = window.setTimeout(() => void this.connectSync(), delay);
    } else {
      const delay = BACKOFF_MS[Math.min(this.eventsAttempt++, BACKOFF_MS.length - 1)] ?? 15_000;
      window.clearTimeout(this.eventsTimer);
      this.eventsTimer = window.setTimeout(() => void this.connectEvents(), delay);
    }
  }

  private handleEvent(raw: unknown): void {
    if (typeof raw !== 'string') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const result = RoomEventSchema.safeParse(parsed);
    if (!result.success) return;
    const event = result.data;
    for (const listener of this.listeners) listener(event);
    // Run results only go to listeners; they would re-render the whole workspace otherwise.
    if (event.type === 'execution') return;
    if (event.type === 'hello') {
      this.set({ role: event.role, lastEvent: event });
      return;
    }
    if (event.type === 'member-updated' && event.userId === this.selfId) {
      this.set({ role: event.role, lastEvent: event });
      return;
    }
    if (event.type === 'member-removed' && event.userId === this.selfId) {
      this.set({ gone: 'removed', lastEvent: event });
      return;
    }
    if (event.type === 'room-deleted') {
      this.set({ gone: 'deleted', lastEvent: event });
      return;
    }
    this.set({ lastEvent: event });
  }
}
