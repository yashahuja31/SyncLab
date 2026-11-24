import { ROLES } from '@synclab/shared';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { randomToken } from '../auth/tokens.js';

const KEY_PREFIX = 'synclab:ticket:';

const TicketSchema = z.object({
  userId: z.string(),
  roomId: z.string(),
  role: z.enum(ROLES),
});
export type Ticket = z.infer<typeof TicketSchema>;

/**
 * Single-use WebSocket tickets. The browser exchanges its access token for a ticket over HTTPS and
 * passes only the ticket in the WebSocket URL, so the JWT never appears in URLs or proxy logs.
 */
export class TicketStore {
  constructor(
    private readonly redis: Redis,
    readonly ttlSec: number,
  ) {}

  async issue(ticket: Ticket): Promise<string> {
    const value = randomToken();
    await this.redis.set(KEY_PREFIX + value, JSON.stringify(ticket), 'EX', this.ttlSec);
    return value;
  }

  /** Atomically read and delete. Returns null for unknown, expired or already-used tickets. */
  async redeem(value: string): Promise<Ticket | null> {
    if (!/^[\w-]{20,64}$/.test(value)) return null;
    const raw = await this.redis.getdel(KEY_PREFIX + value);
    if (!raw) return null;
    try {
      const parsed = TicketSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
