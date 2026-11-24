import { AUTH_COOKIES, CSRF_HEADER, type AuthResponse, type RoomDetail } from '@synclab/shared';
import { Redis } from 'ioredis';
import { buildApp, type BuiltApp } from '../app.js';
import { loadConfig, type Config } from '../config.js';
import { MemoryControlBus } from '../lib/control-bus.js';
import { createDb, type Db } from '../lib/db.js';
import type { ClerkGateway } from '../modules/auth/clerk.js';
import { testUrls } from './env.js';

export type TestContext = BuiltApp & {
  db: Db;
  redis: Redis;
  bus: MemoryControlBus;
  config: Config;
};

export function testConfig(overrides: Record<string, string> = {}): Config {
  const { databaseUrl, redisUrl } = testUrls();
  return loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    JWT_SECRET: 'integration-test-secret-that-is-long-enough',
    AUTH_RATE_PER_MIN: '10000',
    REST_RATE_PER_MIN: '10000',
    ...overrides,
  });
}

export async function resetState(db: Db, redis: Redis): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE yjs_updates, yjs_snapshots, room_members, refresh_tokens, user_preferences, rooms, users CASCADE',
  );
  await redis.flushdb();
}

export async function createTestContext(
  overrides: Record<string, string> = {},
  { reset = true, clerk = null }: { reset?: boolean; clerk?: ClerkGateway | null } = {},
): Promise<TestContext> {
  const config = testConfig(overrides);
  const db = createDb(config.databaseUrl);
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
  if (reset) await resetState(db, redis);
  const bus = new MemoryControlBus();
  const built = await buildApp({ config, db, redis, bus, clerk, readinessChecks: [] });
  return { ...built, db, redis, bus, config };
}

export async function closeTestContext(ctx: TestContext | undefined): Promise<void> {
  if (!ctx) return;
  await ctx.app.close();
  await ctx.db.$disconnect();
  ctx.redis.disconnect();
}

export type TestUser = AuthResponse & { cookies: Record<string, string>; password: string };

export function cookiesFrom(setCookie: string | string[] | undefined): Record<string, string> {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const out: Record<string, string> = {};
  for (const c of list) {
    const [pair] = c.split(';');
    const idx = pair?.indexOf('=') ?? -1;
    if (pair && idx > 0) out[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return out;
}

export function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export async function registerUser(ctx: TestContext, username: string): Promise<TestUser> {
  const password = `correct-horse-battery-staple-${String(username.length)}`;
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username, email: `${username}@example.test`, password },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  return { ...res.json<AuthResponse>(), cookies: cookiesFrom(res.headers['set-cookie']), password };
}

export function auth(user: { accessToken: string }): Record<string, string> {
  return { authorization: `Bearer ${user.accessToken}` };
}

export function csrfHeaders(cookies: Record<string, string>): Record<string, string> {
  return { cookie: cookieHeader(cookies), [CSRF_HEADER]: cookies[AUTH_COOKIES.csrf] ?? '' };
}

export async function createRoom(
  ctx: TestContext,
  owner: TestUser,
  name = 'Algorithms lab',
): Promise<RoomDetail> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/rooms',
    headers: auth(owner),
    payload: { name, language: 'python' },
  });
  if (res.statusCode !== 201) throw new Error(`create room failed: ${res.statusCode} ${res.body}`);
  return res.json<RoomDetail>();
}

export async function joinRoom(ctx: TestContext, user: TestUser, room: RoomDetail): Promise<void> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/api/rooms/${room.id}/join`,
    headers: auth(user),
    payload: { inviteCode: room.inviteCode },
  });
  if (res.statusCode !== 200) throw new Error(`join failed: ${res.statusCode} ${res.body}`);
}
