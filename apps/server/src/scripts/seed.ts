import { loadConfig } from '../config.js';
import { createDb } from '../lib/db.js';

/** Idempotent seed. Phase 1 adds demo users and a demo room. */
async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDb(config.databaseUrl);
  try {
    await db.$queryRaw`SELECT 1`;
    console.warn('seed: database reachable, nothing to seed yet');
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
