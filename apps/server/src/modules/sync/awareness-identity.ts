import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';

export type Identity = { id: string; name: string; color: number };

export type RewrittenAwareness = { update: Uint8Array; clientIds: number[] };

/**
 * Rewrite an encoded awareness update so the `user` field of every state carries the
 * server-verified identity of the connection that sent it. A client can therefore never appear
 * under someone else's name or color. Other fields (cursor, selection, pointer) pass through.
 *
 * Wire format (y-protocols/awareness): varUint count, then per entry
 * varUint clientID, varUint clock, varString JSON state ("null" when removed).
 */
export function rewriteAwareness(update: Uint8Array, identity: Identity): RewrittenAwareness {
  const decoder = decoding.createDecoder(update);
  const encoder = encoding.createEncoder();
  const count = decoding.readVarUint(decoder);
  encoding.writeVarUint(encoder, count);
  const clientIds: number[] = [];
  for (let i = 0; i < count; i++) {
    const clientId = decoding.readVarUint(decoder);
    const clock = decoding.readVarUint(decoder);
    const raw = decoding.readVarString(decoder);
    clientIds.push(clientId);
    let state: unknown;
    try {
      state = JSON.parse(raw);
    } catch {
      state = null;
    }
    const next =
      state !== null && typeof state === 'object' && !Array.isArray(state)
        ? { ...(state as Record<string, unknown>), user: identity }
        : null;
    encoding.writeVarUint(encoder, clientId);
    encoding.writeVarUint(encoder, clock);
    encoding.writeVarString(encoder, JSON.stringify(next));
  }
  return { update: encoding.toUint8Array(encoder), clientIds };
}
