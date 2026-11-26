/**
 * Real-time sync benchmark: many clients in one room, measuring how long an edit takes to reach
 * every other client through the server, and how long joining takes.
 *
 *   npm run bench:ws                                  # against the Docker stack on :8088
 *   BENCH_BASE_URL=http://localhost:3000 BENCH_USERS=4 BENCH_EDITS=400 npm run bench:ws
 *
 * It registers its own users (BENCH_USERS, each with BENCH_CONNECTIONS_PER_USER connections, at
 * most the server's MAX_CONNECTIONS_PER_USER), creates a room, and connects every client with the
 * real y-websocket protocol through the reverse proxy. Then BENCH_EDITS edits are made, one at a
 * time from a random client every BENCH_INTERVAL_MS; each edit carries its send time, and every
 * other client records when it arrives. All clients share this process's clock, so the latency is
 * exact. The room and the users are deleted at the end. Results go to bench/results.json; these are
 * the only benchmark numbers the project reports.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';

const BASE = process.env.BENCH_BASE_URL ?? 'http://localhost:8088';
const USERS = Number(process.env.BENCH_USERS ?? 4);
const PER_USER = Number(process.env.BENCH_CONNECTIONS_PER_USER ?? 8);
const EDITS = Number(process.env.BENCH_EDITS ?? 500);
const INTERVAL_MS = Number(process.env.BENCH_INTERVAL_MS ?? 20);
const OUT = resolve(import.meta.dirname, '..', 'bench', 'results.json');
const PASSWORD = `bench-${randomBytes(9).toString('base64url')}`;

type User = { username: string; token: string; id: string };
type Client = { doc: Y.Doc; provider: WebsocketProvider };

async function api<T>(
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await fetch(BASE + path, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!res.ok)
    throw new Error(`${init.method ?? 'GET'} ${path}: ${String(res.status)} ${await res.text()}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

async function register(i: number): Promise<User> {
  const username = `bench${String(i)}${randomBytes(3).toString('hex')}`;
  const body = await api<{ accessToken: string; user: { id: string } }>('/api/auth/register', {
    method: 'POST',
    body: { username, email: `${username}@example.test`, password: PASSWORD },
  });
  return { username, token: body.accessToken, id: body.user.id };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round((sorted[Math.max(0, i)] ?? Number.NaN) * 100) / 100;
}

const summary = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return {
    count: s.length,
    p50: percentile(s, 50),
    p90: percentile(s, 90),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: Math.round((s.at(-1) ?? Number.NaN) * 100) / 100,
    mean: Math.round((s.reduce((a, b) => a + b, 0) / Math.max(1, s.length)) * 100) / 100,
  };
};

async function connect(user: User, roomId: string): Promise<{ client: Client; ms: number }> {
  const started = performance.now();
  const { ticket } = await api<{ ticket: string }>(`/api/rooms/${roomId}/ws-ticket`, {
    method: 'POST',
    token: user.token,
  });
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`${BASE.replace(/^http/, 'ws')}/ws`, roomId, doc, {
    params: { ticket },
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
    disableBc: true,
    resyncInterval: -1,
  });
  // Tickets are single use: never let the provider reconnect with a spent one.
  provider.on('connection-close', () => {
    provider.shouldConnect = false;
  });
  await new Promise<void>((resolvePromise, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('a client did not sync within 15 s'));
    }, 15_000);
    provider.on('sync', (synced: boolean) => {
      if (synced) {
        clearTimeout(timer);
        resolvePromise();
      }
    });
  });
  return { client: { doc, provider }, ms: performance.now() - started };
}

async function main(): Promise<void> {
  // Every y-websocket provider adds a process exit listener; many clients exceed Node's default 10.
  process.setMaxListeners(USERS * PER_USER + 10);
  console.log(
    `target ${BASE}: ${String(USERS)} users x ${String(PER_USER)} connections, ${String(EDITS)} edits`,
  );
  const users: User[] = [];
  for (let i = 0; i < USERS; i++) users.push(await register(i));
  const [owner] = users;
  if (!owner) throw new Error('BENCH_USERS must be at least 1');
  const room = await api<{ id: string; inviteCode: string }>('/api/rooms', {
    method: 'POST',
    token: owner.token,
    body: { name: 'Benchmark room', language: 'python' },
  });
  const clients: Client[] = [];
  try {
    for (const user of users.slice(1)) {
      await api(`/api/rooms/${room.id}/join`, {
        method: 'POST',
        token: user.token,
        body: { inviteCode: room.inviteCode },
      });
    }

    // Join: ticket request, WebSocket upgrade, and the first full sync of the room document.
    const joinMs: number[] = [];
    for (const user of users) {
      const batch = await Promise.all(
        Array.from({ length: PER_USER }, () => connect(user, room.id)),
      );
      for (const { client, ms } of batch) {
        clients.push(client);
        joinMs.push(ms);
      }
    }
    console.log(`${String(clients.length)} clients connected and synced`);

    // Edits: each is a small map entry holding its send time, like a keystroke-sized update.
    const latencies: number[] = [];
    let delivered = 0;
    const expected = EDITS * (clients.length - 1);
    clients.forEach((client) => {
      client.doc.getMap<number>('bench').observe((event, tr) => {
        if (tr.local) return;
        const now = performance.now();
        for (const key of event.keysChanged as Set<string>) {
          const sent = client.doc.getMap<number>('bench').get(key);
          if (typeof sent === 'number') {
            latencies.push(now - sent);
            delivered += 1;
          }
        }
      });
    });
    const started = performance.now();
    for (let i = 0; i < EDITS; i++) {
      const sender = clients[Math.floor(Math.random() * clients.length)];
      sender?.doc.getMap<number>('bench').set(`e${String(i)}`, performance.now());
      await new Promise((r) => setTimeout(r, INTERVAL_MS));
    }
    const deadline = performance.now() + 10_000;
    while (delivered < expected && performance.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const seconds = (performance.now() - started) / 1000;

    const results = {
      date: new Date().toISOString(),
      target: BASE,
      setup: {
        users: USERS,
        connectionsPerUser: PER_USER,
        clients: clients.length,
        edits: EDITS,
        editIntervalMs: INTERVAL_MS,
      },
      machine: {
        platform: `${platform()} ${release()}`,
        cpu: cpus()[0]?.model ?? 'unknown',
        cores: cpus().length,
        memoryGb: Math.round(totalmem() / 1024 ** 3),
        node: process.version,
      },
      joinMs: summary(joinMs),
      editLatencyMs: summary(latencies),
      deliveries: { expected, delivered, lost: expected - delivered },
      deliveredPerSecond: Math.round(delivered / seconds),
    };
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(results, null, 2)}\n`);
    console.log(JSON.stringify(results, null, 2));
    console.log(`written to ${OUT}`);
  } finally {
    for (const c of clients) {
      c.provider.destroy();
      c.doc.destroy();
    }
    await api(`/api/rooms/${room.id}`, { method: 'DELETE', token: owner.token }).catch(
      () => undefined,
    );
    for (const user of users) {
      await api('/api/me', {
        method: 'DELETE',
        token: user.token,
        body: { password: PASSWORD, ownedRooms: 'delete' },
      }).catch((err: unknown) => {
        console.warn(`could not delete ${user.username}:`, err);
      });
    }
  }
}

await main();
