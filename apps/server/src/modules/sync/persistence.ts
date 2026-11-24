import * as Y from 'yjs';
import type { Db } from '../../lib/db.js';

export type PersistenceLogger = {
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
};

/**
 * Postgres persistence for Yjs documents.
 *
 * - Incoming updates are buffered per room and appended as one merged row per flush
 *   (`yjs_updates`), so a burst of keystrokes costs one INSERT.
 * - Compaction writes the full document state to `yjs_snapshots` and deletes the updates it
 *   covers, in one transaction. Yjs updates are idempotent, so an update flushed after the snapshot
 *   was taken is harmless when replayed on load.
 */
export class YjsPersistence {
  private readonly pending = new Map<string, Uint8Array[]>();
  private readonly flushing = new Map<string, Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly log: PersistenceLogger,
  ) {}

  /** Load a document. Returns null if the room does not exist. */
  async load(roomId: string): Promise<{ doc: Y.Doc; updatesSinceSnapshot: number } | null> {
    const room = await this.db.room.findUnique({
      where: { id: roomId },
      select: {
        snapshot: { select: { state: true, lastUpdateId: true } },
      },
    });
    if (!room) return null;
    const after = room.snapshot?.lastUpdateId ?? 0n;
    const updates = await this.db.yjsUpdate.findMany({
      where: { roomId, id: { gt: after } },
      orderBy: { id: 'asc' },
      select: { update: true },
    });
    const doc = new Y.Doc({ gc: true });
    doc.transact(() => {
      if (room.snapshot) Y.applyUpdate(doc, room.snapshot.state);
      for (const u of updates) Y.applyUpdate(doc, u.update);
    });
    return { doc, updatesSinceSnapshot: updates.length };
  }

  enqueue(roomId: string, update: Uint8Array): void {
    const list = this.pending.get(roomId);
    if (list) list.push(update);
    else this.pending.set(roomId, [update]);
  }

  hasPending(roomId: string): boolean {
    return (this.pending.get(roomId)?.length ?? 0) > 0;
  }

  /** Write buffered updates for a room. Concurrent calls for the same room are serialised. */
  async flush(roomId: string): Promise<number> {
    const previous = this.flushing.get(roomId);
    if (previous) await previous;
    const batch = this.pending.get(roomId);
    if (!batch || batch.length === 0) return 0;
    this.pending.delete(roomId);
    const merged = new Uint8Array(Y.mergeUpdates(batch));
    const work = (async () => {
      await this.db.$transaction([
        this.db.yjsUpdate.create({ data: { roomId, update: merged } }),
        this.db.room.update({ where: { id: roomId }, data: { lastActivityAt: new Date() } }),
      ]);
    })();
    this.flushing.set(roomId, work);
    try {
      await work;
      return batch.length;
    } catch (err) {
      this.log.warn({ err, roomId }, 'failed to persist yjs updates (room deleted?)');
      return 0;
    } finally {
      this.flushing.delete(roomId);
    }
  }

  /** Replace stored updates with a snapshot of `doc`. */
  async compact(roomId: string, doc: Y.Doc): Promise<void> {
    await this.flush(roomId);
    const state = new Uint8Array(Y.encodeStateAsUpdate(doc));
    try {
      await this.db.$transaction(async (tx) => {
        const last = await tx.yjsUpdate.findFirst({
          where: { roomId },
          orderBy: { id: 'desc' },
          select: { id: true },
        });
        const lastUpdateId = last?.id ?? 0n;
        await tx.yjsSnapshot.upsert({
          where: { roomId },
          create: { roomId, state, lastUpdateId },
          update: { state, lastUpdateId },
        });
        await tx.yjsUpdate.deleteMany({ where: { roomId, id: { lte: lastUpdateId } } });
      });
    } catch (err) {
      this.log.warn({ err, roomId }, 'failed to compact yjs document (room deleted?)');
    }
  }

  drop(roomId: string): void {
    this.pending.delete(roomId);
  }
}
