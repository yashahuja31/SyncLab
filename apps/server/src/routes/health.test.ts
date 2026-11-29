import { Redis } from 'ioredis';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { loadConfig } from '../config.js';
import { MemoryControlBus } from '../lib/control-bus.js';
import { createDb } from '../lib/db.js';

// These route tests exercise the real app without starting a Redis-backed job queue.
vi.mock('../modules/executions/executions.service.js', () => ({
  ExecutionsService: class {
    close() {
      return Promise.resolve();
    }
  },
}));

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
});

/** Dependencies that never connect: health routes must not touch them. */
function offlineDeps() {
  return {
    config,
    db: createDb(config.databaseUrl),
    redis: Object.assign(new Redis(config.redisUrl, { lazyConnect: true }), {
      rateLimit(
        _key: string,
        window: number,
        _max: number,
        _continueExceeding: boolean,
        _backoff: boolean,
        done: (error: null, result: [number, number]) => void,
      ) {
        done(null, [1, window]);
      },
    }),
    bus: new MemoryControlBus(),
  };
}

let built: BuiltApp | undefined;
afterEach(async () => {
  await built?.app.close();
  built = undefined;
});

describe('health routes', () => {
  it('reports liveness without touching dependencies', async () => {
    built = await buildApp({ ...offlineDeps(), readinessChecks: [] });
    const res = await built.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toBeTypeOf('string');
  });

  it('returns 503 with the failing dependency named', async () => {
    built = await buildApp({
      ...offlineDeps(),
      readinessChecks: [
        { name: 'postgres', check: () => Promise.resolve() },
        { name: 'redis', check: () => Promise.reject(new Error('connection refused')) },
      ],
    });
    const res = await built.app.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      status: 'unavailable',
      checks: { postgres: 'ok', redis: 'connection refused' },
    });
  });

  it('reports not ready while shutting down', async () => {
    built = await buildApp({ ...offlineDeps(), readinessChecks: [] });
    built.markShuttingDown();
    const res = await built.app.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
  });

  it('echoes a well-formed incoming request id', async () => {
    built = await buildApp({ ...offlineDeps(), readinessChecks: [] });
    const res = await built.app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'abc-12345678' },
    });
    expect(res.headers['x-request-id']).toBe('abc-12345678');
  });
});

describe('API docs', () => {
  it('are served at /docs when enabled', async () => {
    built = await buildApp({ ...offlineDeps(), readinessChecks: [] });
    expect((await built.app.inject({ method: 'GET', url: '/docs/json' })).statusCode).toBe(200);
  });

  it('do not exist when disabled, as in production', async () => {
    const deps = offlineDeps();
    built = await buildApp({
      ...deps,
      config: { ...deps.config, apiDocs: false },
      readinessChecks: [],
    });
    for (const url of ['/docs', '/docs/json', '/docs/static/index.html']) {
      expect((await built.app.inject({ method: 'GET', url })).statusCode, url).toBe(404);
    }
  });
});
