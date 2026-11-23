import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../app.js';
import { loadConfig } from '../config.js';

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
});

let built: BuiltApp | undefined;
afterEach(async () => {
  await built?.app.close();
  built = undefined;
});

describe('health routes', () => {
  it('reports liveness without touching dependencies', async () => {
    built = await buildApp({ config, readinessChecks: [] });
    const res = await built.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toBeTypeOf('string');
  });

  it('returns 503 with the failing dependency named', async () => {
    built = await buildApp({
      config,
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
    built = await buildApp({ config, readinessChecks: [] });
    built.markShuttingDown();
    const res = await built.app.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(503);
  });

  it('echoes a well-formed incoming request id', async () => {
    built = await buildApp({ config, readinessChecks: [] });
    const res = await built.app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'abc-12345678' },
    });
    expect(res.headers['x-request-id']).toBe('abc-12345678');
  });
});
