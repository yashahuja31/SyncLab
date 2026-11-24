import { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testUrls } from '../test/env.js';
import { waitFor } from '../test/ws-clients.js';
import { CONTROL_CHANNEL, RedisControlBus, type ControlEvent } from './control-bus.js';

/**
 * The control bus is how one server instance tells every other instance to update or close live
 * WebSocket connections (role changes, removals, room deletion). Two buses on separate Redis
 * connections stand in for two app instances.
 */
const clients: Redis[] = [];
const buses: RedisControlBus[] = [];

function bus(onInvalid?: (raw: string) => void): RedisControlBus {
  const { redisUrl } = testUrls();
  const pub = new Redis(redisUrl);
  const sub = new Redis(redisUrl);
  clients.push(pub, sub);
  const b = new RedisControlBus(pub, sub, onInvalid);
  buses.push(b);
  return b;
}

beforeEach(() => {
  clients.length = 0;
  buses.length = 0;
});

afterEach(async () => {
  for (const b of buses) await b.close();
  for (const c of clients) c.disconnect();
});

describe('RedisControlBus', () => {
  it('delivers events published on one instance to every other instance', async () => {
    const a = bus();
    const b = bus();
    const seenA: ControlEvent[] = [];
    const seenB: ControlEvent[] = [];
    a.subscribe((e) => seenA.push(e));
    b.subscribe((e) => seenB.push(e));
    await Promise.all([a.whenReady(), b.whenReady()]);
    const event: ControlEvent = {
      type: 'member-updated',
      roomId: 'r1',
      userId: 'u1',
      role: 'viewer',
    };
    await a.publish(event);
    await waitFor(() => seenA.length === 1 && seenB.length === 1, 5000, 'both instances');
    expect(seenB[0]).toEqual(event);
  });

  it('stops delivering to an unsubscribed listener', async () => {
    const a = bus();
    const seen: ControlEvent[] = [];
    const stop = a.subscribe((e) => seen.push(e));
    await a.publish({ type: 'room-deleted', roomId: 'r1' });
    await waitFor(() => seen.length === 1, 5000, 'first event');
    stop();
    await a.publish({ type: 'room-deleted', roomId: 'r2' });
    await new Promise((r) => setTimeout(r, 200));
    expect(seen).toHaveLength(1);
  });

  it('ignores malformed messages and reports them', async () => {
    const invalid: string[] = [];
    const a = bus((raw) => invalid.push(raw));
    const seen: ControlEvent[] = [];
    a.subscribe((e) => seen.push(e));
    await a.whenReady();
    const { redisUrl } = testUrls();
    const raw = new Redis(redisUrl);
    clients.push(raw);
    await raw.publish(CONTROL_CHANNEL, 'not json');
    await raw.publish(
      CONTROL_CHANNEL,
      JSON.stringify({ type: 'member-updated', roomId: 'r', role: 'king' }),
    );
    await a.publish({ type: 'member-joined', roomId: 'r', userId: 'u' });
    await waitFor(
      () => seen.length === 1 && invalid.length === 2,
      5000,
      'valid and invalid messages',
    );
    expect(seen[0]).toEqual({ type: 'member-joined', roomId: 'r', userId: 'u' });
  });
});
