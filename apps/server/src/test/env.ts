import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT_ENV = resolve(import.meta.dirname, '../../../../.env');

/**
 * Connection strings for integration tests. They reuse the developer's DATABASE_URL / REDIS_URL but
 * point at a dedicated `<db>_test` database and Redis logical database 15, so tests never touch
 * development data.
 */
export function testUrls(): { databaseUrl: string; redisUrl: string } {
  if (!process.env.DATABASE_URL && existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
  const db = new URL(
    process.env.DATABASE_URL ?? 'postgresql://synclab:synclab@localhost:5432/synclab',
  );
  if (!db.pathname.endsWith('_test')) db.pathname = `${db.pathname}_test`;
  const redis = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  redis.pathname = '/15';
  return { databaseUrl: db.toString(), redisUrl: redis.toString() };
}
