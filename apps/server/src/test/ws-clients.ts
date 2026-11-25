import type { WsTicketResponse } from '@synclab/shared';
import * as encoding from 'lib0/encoding';
import { WebSocket } from 'ws';
import * as syncProtocol from 'y-protocols/sync';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { auth, type TestContext, type TestUser } from './harness.js';

export type Closed = { code: number; reason: string };

export async function listen(ctx: TestContext): Promise<number> {
  await ctx.app.listen({ port: 0, host: '127.0.0.1' });
  const address = ctx.app.server.address();
  if (!address || typeof address === 'string') throw new Error('no address');
  return address.port;
}

export async function issueTicket(
  ctx: TestContext,
  user: TestUser,
  roomId: string,
): Promise<string> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/api/rooms/${roomId}/ws-ticket`,
    headers: auth(user),
  });
  if (res.statusCode !== 200) throw new Error(`ticket failed: ${res.statusCode} ${res.body}`);
  return res.json<WsTicketResponse>().ticket;
}

export async function waitFor(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 5000,
  label = 'condition',
): Promise<void> {
  const start = Date.now();
  while (!(await check())) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A bare WebSocket that records binary messages and how it closed. */
export class RawClient {
  readonly ws: WebSocket;
  readonly messages: (Uint8Array | string)[] = [];
  readonly opened: Promise<void>;
  readonly closed: Promise<Closed>;

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.opened = new Promise((resolve, reject) => {
      this.ws.once('open', () => {
        resolve();
      });
      this.ws.once('error', reject);
    });
    this.closed = new Promise((resolve) => {
      this.ws.once('close', (code, reason) => {
        resolve({ code, reason: reason.toString() });
      });
    });
    this.ws.on('message', (data, isBinary) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
      this.messages.push(isBinary ? new Uint8Array(buf) : buf.toString('utf8'));
    });
  }

  json(): unknown[] {
    return this.messages
      .filter((m): m is string => typeof m === 'string')
      .map((m) => JSON.parse(m) as unknown);
  }

  close(): void {
    this.ws.close();
  }
}

export function rawClient(
  port: number,
  channel: 'ws' | 'events',
  roomId: string,
  ticket: string,
): RawClient {
  return new RawClient(
    `ws://127.0.0.1:${port}/${channel}/${roomId}?ticket=${encodeURIComponent(ticket)}`,
  );
}

/** Encode a y-websocket sync "update" message for `update`. */
export function updateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

/** An update that inserts `text` at the start of the shared code, made by a fresh client. */
export function insertUpdate(text: string): Uint8Array {
  const doc = new Y.Doc();
  let captured: Uint8Array = new Uint8Array();
  doc.on('update', (u: Uint8Array) => {
    captured = u;
  });
  doc.getText('monaco').insert(0, text);
  doc.destroy();
  return captured;
}

export type SyncClient = {
  doc: Y.Doc;
  provider: WebsocketProvider;
  text: () => string;
  destroy: () => void;
};

/** A real y-websocket client, as the browser uses it. Resolves once the initial sync completes. */
export async function syncClient(
  port: number,
  roomId: string,
  ticket: string,
): Promise<SyncClient> {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`ws://127.0.0.1:${port}/ws`, roomId, doc, {
    params: { ticket },
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
    disableBc: true,
    maxBackoffTime: 100_000,
  });
  // Tickets are single use: a reconnect would need a new one, so tests never reconnect.
  provider.on('connection-close', () => {
    provider.shouldConnect = false;
  });
  await waitFor(() => provider.synced, 5000, 'initial sync');
  return {
    doc,
    provider,
    text: () => doc.getText('monaco').toJSON(),
    destroy: () => {
      provider.destroy();
      doc.destroy();
    },
  };
}
