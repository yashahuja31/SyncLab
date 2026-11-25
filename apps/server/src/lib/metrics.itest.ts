import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  createRoom,
  createTestContext,
  registerUser,
  type TestContext,
} from '../test/harness.js';
import { issueTicket, listen, rawClient, waitFor } from '../test/ws-clients.js';

let ctx: TestContext;

beforeEach(async () => {
  ctx = await createTestContext();
});
afterEach(async () => {
  await closeTestContext(ctx);
});

const scrape = async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/metrics' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toContain('text/plain');
  return res.body;
};

describe('GET /metrics', () => {
  it('counts requests by route pattern, not by raw URL', async () => {
    const owner = await registerUser(ctx, 'owner');
    const room = await createRoom(ctx, owner);
    await ctx.app.inject({ method: 'GET', url: `/api/rooms/${room.id}`, headers: auth(owner) });
    const body = await scrape();
    expect(body).toMatch(
      /synclab_http_requests_total\{method="GET",route="\/api\/rooms\/:id",status="200"\} 1/,
    );
    expect(body).not.toContain(room.id);
    expect(body).toContain('synclab_server_process_cpu_user_seconds_total');
  });

  it('reports open WebSocket connections and loaded rooms', async () => {
    const port = await listen(ctx);
    const owner = await registerUser(ctx, 'owner');
    const room = await createRoom(ctx, owner);
    const events = rawClient(port, 'events', room.id, await issueTicket(ctx, owner, room.id));
    await waitFor(() => events.json().length > 0);
    const body = await scrape();
    expect(body).toContain('synclab_websocket_connections{channel="events"} 1');
    expect(body).toContain('synclab_websocket_connections{channel="sync"} 0');
    expect(body).toMatch(/synclab_rooms_loaded \d+/);
    events.close();
  });

  it('counts queued and refused runs', async () => {
    const owner = await registerUser(ctx, 'owner');
    const room = await createRoom(ctx, owner);
    const run = () =>
      ctx.app.inject({
        method: 'POST',
        url: `/api/rooms/${room.id}/execute`,
        headers: auth(owner),
        payload: { language: 'python', source: 'print(1)' },
      });
    expect((await run()).statusCode).toBe(202);
    expect((await run()).statusCode).toBe(409);
    const body = await scrape();
    expect(body).toContain('synclab_executions_queued_total{language="python"} 1');
    expect(body).toContain('synclab_executions_refused_total{reason="run_in_progress"} 1');
  });

  it('is not part of the public OpenAPI document', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json<{ paths: Record<string, unknown> }>().paths)).not.toContain(
      '/metrics',
    );
  });
});
