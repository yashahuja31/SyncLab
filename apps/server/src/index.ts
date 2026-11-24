import { Redis } from 'ioredis';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { RedisControlBus } from './lib/control-bus.js';
import { createDb } from './lib/db.js';
import { createClerkGateway } from './modules/auth/clerk.js';

const SHUTDOWN_GRACE_MS = 10_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDb(config.databaseUrl);
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });
  const subscriber = new Redis(config.redisUrl);
  const bus = new RedisControlBus(redis, subscriber);

  const { app, markShuttingDown } = await buildApp({
    config,
    db,
    redis,
    bus,
    clerk: config.clerk ? createClerkGateway(config.clerk) : null,
    readinessChecks: [
      {
        name: 'postgres',
        check: async () => {
          await db.$queryRaw`SELECT 1`;
        },
      },
      {
        name: 'redis',
        check: async () => {
          await redis.ping();
        },
      },
    ],
  });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    markShuttingDown();
    app.log.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), SHUTDOWN_GRACE_MS);
    force.unref();
    try {
      await app.close();
      await bus.close();
      await Promise.allSettled([db.$disconnect(), redis.quit(), subscriber.quit()]);
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'error during shutdown');
      process.exit(1);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // Do not accept connections until this instance receives control events (role changes, removals).
  await bus.whenReady();
  await app.listen({ host: config.host, port: config.port });
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
