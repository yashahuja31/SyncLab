import type { Role } from '@synclab/shared';
import { canWrite, LANGUAGES } from '@synclab/shared';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import type { WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import type * as Y from 'yjs';
import { rewriteAwareness, type Identity } from './awareness-identity.js';
import { DOC_KEYS, ensureProjectTree } from './doc-state.js';
import type { YjsPersistence } from './persistence.js';

/** y-websocket top-level message types. */
export const MESSAGE = { sync: 0, awareness: 1, auth: 2, queryAwareness: 3 } as const;

const FLUSH_DELAY_MS = 250;
const SERVER_ORIGIN = Symbol('synclab-server');

export type SyncConnection = {
  ws: WebSocket;
  userId: string;
  role: Role;
  identity: Identity;
  /** Provisional connections stay silent until the server rechecks room membership. */
  active: boolean;
  /** Awareness client ids announced over this connection, removed when it closes. */
  awarenessIds: Set<number>;
  /** Write messages dropped because the connection is read-only (exposed for tests and metrics). */
  droppedWrites: number;
};

export type SharedRoomOptions = {
  maxShapes: number;
  maxFiles: number;
  compactEveryUpdates: number;
  compactDebounceMs: number;
};

export type SharedRoomLogger = {
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
};

function send(conn: SyncConnection, message: Uint8Array): void {
  if (conn.active && conn.ws.readyState === conn.ws.OPEN) conn.ws.send(message);
}

/**
 * One in-memory Yjs document and its awareness for a room, shared by every connection to it.
 * Viewer enforcement lives here: sync step 2 and update messages from read-only connections are
 * dropped before they reach the document.
 */
export class SharedRoom {
  readonly awareness: awarenessProtocol.Awareness;
  readonly connections = new Set<SyncConnection>();
  private flushTimer: NodeJS.Timeout | undefined;
  private compactTimer: NodeJS.Timeout | undefined;
  private updatesSinceSnapshot: number;
  private destroyed = false;

  constructor(
    readonly roomId: string,
    readonly doc: Y.Doc,
    private readonly persistence: YjsPersistence,
    private readonly options: SharedRoomOptions,
    private readonly log: SharedRoomLogger,
    initialUpdatesSinceSnapshot = 0,
  ) {
    this.updatesSinceSnapshot = initialUpdatesSinceSnapshot;
    this.awareness = new awarenessProtocol.Awareness(doc);
    this.awareness.setLocalState(null);
    doc.on('update', this.onDocUpdate);
    this.awareness.on('update', this.onAwarenessUpdate);
    doc.getMap(DOC_KEYS.shapes).observe(this.enforceShapeLimit);
    doc.getMap(DOC_KEYS.files).observe(this.enforceFileLimit);
    doc.getMap(DOC_KEYS.contents).observe(this.dropOrphans);
    doc.getMap(DOC_KEYS.drafts).observe(this.dropOrphans);
    // Rooms created before projects existed get their tree now; the change is persisted like any
    // other update and reaches clients in the first sync.
    doc.transact(() => ensureProjectTree(doc), SERVER_ORIGIN);
  }

  addConnection(conn: SyncConnection, deferInitialSync = false): void {
    conn.active = !deferInitialSync;
    this.connections.add(conn);
    if (!deferInitialSync) this.sendInitialState(conn);
  }

  /** Enable a provisional connection after the caller has revalidated its membership and role. */
  sendInitialState(conn: SyncConnection): void {
    if (!this.connections.has(conn)) return;
    conn.active = true;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE.sync);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    send(conn, encoding.toUint8Array(encoder));
    const states = this.awareness.getStates();
    if (states.size > 0) {
      send(conn, this.encodeAwareness([...states.keys()]));
    }
  }

  removeConnection(conn: SyncConnection): void {
    if (!this.connections.delete(conn)) return;
    if (conn.awarenessIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, [...conn.awarenessIds], null);
    }
  }

  handleMessage(conn: SyncConnection, data: Uint8Array): void {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    switch (type) {
      case MESSAGE.sync:
        this.handleSync(conn, decoder);
        return;
      case MESSAGE.awareness: {
        const { update, clientIds } = rewriteAwareness(
          decoding.readVarUint8Array(decoder),
          conn.identity,
        );
        for (const id of clientIds) conn.awarenessIds.add(id);
        awarenessProtocol.applyAwarenessUpdate(this.awareness, update, conn);
        return;
      }
      case MESSAGE.queryAwareness:
        send(conn, this.encodeAwareness([...this.awareness.getStates().keys()]));
        return;
      default:
        return;
    }
  }

  setRole(userId: string, role: Role): void {
    for (const c of this.connections) if (c.userId === userId) c.role = role;
  }

  connectionsOf(userId: string): SyncConnection[] {
    return [...this.connections].filter((c) => c.userId === userId);
  }

  /** Write pending updates and replace them with a snapshot. */
  async persistNow(): Promise<void> {
    clearTimeout(this.flushTimer);
    clearTimeout(this.compactTimer);
    await this.persistence.compact(this.roomId, this.doc);
    this.updatesSinceSnapshot = 0;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.flushTimer);
    clearTimeout(this.compactTimer);
    this.doc.off('update', this.onDocUpdate);
    this.awareness.off('update', this.onAwarenessUpdate);
    this.awareness.destroy();
    this.doc.destroy();
  }

  private handleSync(conn: SyncConnection, decoder: decoding.Decoder): void {
    const subType = decoding.peekVarUint(decoder);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE.sync);
    if (subType !== syncProtocol.messageYjsSyncStep1 && !canWrite(conn.role)) {
      // Read-only connection trying to change the document: drop it. Step 1 (a state request) is
      // still answered so viewers receive the current document.
      conn.droppedWrites += 1;
      return;
    }
    syncProtocol.readSyncMessage(decoder, encoder, this.doc, conn, (err: Error) => {
      this.log.warn(
        { err, roomId: this.roomId, userId: conn.userId },
        'rejected malformed yjs update',
      );
    });
    if (encoding.length(encoder) > 1) send(conn, encoding.toUint8Array(encoder));
  }

  private encodeAwareness(clients: number[]): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE.awareness);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients),
    );
    return encoding.toUint8Array(encoder);
  }

  private readonly onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE.sync);
    syncProtocol.writeUpdate(encoder, update);
    const message = encoding.toUint8Array(encoder);
    for (const c of this.connections) if (c !== origin) send(c, message);

    this.persistence.enqueue(this.roomId, update);
    this.updatesSinceSnapshot += 1;
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = undefined;
      void this.persistence.flush(this.roomId);
    }, FLUSH_DELAY_MS);
    this.scheduleCompaction();
  };

  private readonly onAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    _origin: unknown,
  ): void => {
    const changed = [...added, ...updated, ...removed];
    if (changed.length === 0) return;
    const message = this.encodeAwareness(changed);
    for (const c of this.connections) send(c, message);
  };

  /** Compact after N updates, or once edits pause for the debounce interval. */
  private scheduleCompaction(): void {
    clearTimeout(this.compactTimer);
    const run = () => {
      this.compactTimer = undefined;
      void this.persistNow().catch((err: unknown) => {
        this.log.error({ err, roomId: this.roomId }, 'compaction failed');
      });
    };
    if (this.updatesSinceSnapshot >= this.options.compactEveryUpdates) {
      this.updatesSinceSnapshot = 0;
      run();
      return;
    }
    this.compactTimer = setTimeout(run, this.options.compactDebounceMs);
  }

  /**
   * File text (`contents`, keyed by file id) and language drafts (`drafts`, keyed
   * `<file id>:<language>`) only exist for files in the tree, which the file limit caps. Clients add
   * them in the same transaction as the file, so anything added without one is removed; this keeps
   * the room's size bounded by the file limit.
   */
  private readonly dropOrphans = (event: Y.YMapEvent<unknown>, tr: Y.Transaction): void => {
    if (tr.origin === SERVER_ORIGIN) return;
    const files = this.doc.getMap(DOC_KEYS.files);
    const map = event.target;
    const orphans = [...event.changes.keys.entries()]
      .filter(([, change]) => change.action !== 'delete')
      .map(([key]) => key)
      .filter((key) => {
        const [fileId = '', language, ...rest] = key.split(':');
        if (map === this.doc.getMap(DOC_KEYS.contents)) return !files.has(key);
        return (
          !files.has(fileId) ||
          rest.length > 0 ||
          !(LANGUAGES as readonly string[]).includes(language ?? '')
        );
      });
    if (orphans.length === 0) return;
    queueMicrotask(() => {
      this.doc.transact(() => {
        for (const key of orphans) map.delete(key);
      }, SERVER_ORIGIN);
    });
  };

  /** Remove files and folders added beyond the per-room limit, with their text. */
  private readonly enforceFileLimit = (event: Y.YMapEvent<unknown>, tr: Y.Transaction): void => {
    if (tr.origin === SERVER_ORIGIN) return;
    const files = this.doc.getMap(DOC_KEYS.files);
    const excess = files.size - this.options.maxFiles;
    if (excess <= 0) return;
    const added = [...event.changes.keys.entries()]
      .filter(([, change]) => change.action === 'add')
      .map(([key]) => key)
      .slice(-excess);
    queueMicrotask(() => {
      this.doc.transact(() => {
        const contents = this.doc.getMap(DOC_KEYS.contents);
        const drafts = this.doc.getMap(DOC_KEYS.drafts);
        for (const key of added) {
          files.delete(key);
          contents.delete(key);
          for (const draft of [...drafts.keys()]) {
            if (draft.startsWith(`${key}:`)) drafts.delete(draft);
          }
        }
      }, SERVER_ORIGIN);
    });
  };

  /** Remove shapes added beyond the per-room limit. The server is an authoritative writer. */
  private readonly enforceShapeLimit = (event: Y.YMapEvent<unknown>, tr: Y.Transaction): void => {
    if (tr.origin === SERVER_ORIGIN) return;
    const shapes = this.doc.getMap(DOC_KEYS.shapes);
    const excess = shapes.size - this.options.maxShapes;
    if (excess <= 0) return;
    const added = [...event.changes.keys.entries()]
      .filter(([, change]) => change.action === 'add')
      .map(([key]) => key)
      .slice(-excess);
    queueMicrotask(() => {
      this.doc.transact(() => {
        const zorder = this.doc.getArray<string>(DOC_KEYS.zorder);
        for (const key of added) {
          shapes.delete(key);
          const idx = zorder.toArray().indexOf(key);
          if (idx >= 0) zorder.delete(idx, 1);
        }
      }, SERVER_ORIGIN);
    });
  };
}
