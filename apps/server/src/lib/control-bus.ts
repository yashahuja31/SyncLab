import type { Role } from '@synclab/shared';
import type { Redis } from 'ioredis';
import { z } from 'zod';

/**
 * Control events change who may hold a live connection to a room. They are published by the
 * REST layer and consumed by the sync and events servers on every app instance, which update or
 * close affected WebSocket connections immediately.
 */
export type ControlEvent =
  | { type: 'member-updated'; roomId: string; userId: string; role: Role }
  | { type: 'member-removed'; roomId: string; userId: string }
  | { type: 'member-joined'; roomId: string; userId: string }
  | { type: 'room-renamed'; roomId: string; name: string }
  | { type: 'room-deleted'; roomId: string };

const ControlEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('member-updated'),
    roomId: z.string(),
    userId: z.string(),
    role: z.enum(['owner', 'editor', 'viewer']),
  }),
  z.object({ type: z.literal('member-removed'), roomId: z.string(), userId: z.string() }),
  z.object({ type: z.literal('member-joined'), roomId: z.string(), userId: z.string() }),
  z.object({ type: z.literal('room-renamed'), roomId: z.string(), name: z.string() }),
  z.object({ type: z.literal('room-deleted'), roomId: z.string() }),
]);

export type ControlListener = (event: ControlEvent) => void;

export interface ControlBus {
  publish(event: ControlEvent): Promise<void>;
  subscribe(listener: ControlListener): () => void;
  close(): Promise<void>;
}

export const CONTROL_CHANNEL = 'synclab:control';

/** Redis pub/sub implementation so every server instance sees every event. */
export class RedisControlBus implements ControlBus {
  private readonly listeners = new Set<ControlListener>();
  private readonly ready: Promise<unknown>;

  constructor(
    private readonly publisher: Redis,
    private readonly subscriber: Redis,
    private readonly onInvalid: (raw: string) => void = () => undefined,
  ) {
    this.ready = subscriber.subscribe(CONTROL_CHANNEL);
    subscriber.on('message', (channel: string, raw: string) => {
      if (channel !== CONTROL_CHANNEL) return;
      let json: unknown;
      try {
        json = JSON.parse(raw);
      } catch {
        this.onInvalid(raw);
        return;
      }
      const parsed = ControlEventSchema.safeParse(json);
      if (!parsed.success) {
        this.onInvalid(raw);
        return;
      }
      for (const l of this.listeners) l(parsed.data);
    });
  }

  /** Resolves once this instance's Redis subscription is active (events published earlier are missed). */
  async whenReady(): Promise<void> {
    await this.ready;
  }

  async publish(event: ControlEvent): Promise<void> {
    await this.ready;
    await this.publisher.publish(CONTROL_CHANNEL, JSON.stringify(event));
  }

  subscribe(listener: ControlListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async close(): Promise<void> {
    this.listeners.clear();
    await this.subscriber.unsubscribe(CONTROL_CHANNEL);
  }
}

/** Single-process implementation used by unit tests. */
export class MemoryControlBus implements ControlBus {
  readonly published: ControlEvent[] = [];
  private readonly listeners = new Set<ControlListener>();

  publish(event: ControlEvent): Promise<void> {
    this.published.push(event);
    for (const l of this.listeners) l(event);
    return Promise.resolve();
  }

  subscribe(listener: ControlListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): Promise<void> {
    this.listeners.clear();
    return Promise.resolve();
  }
}
