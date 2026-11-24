import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import pg from 'pg';
import { testUrls } from './env.js';

const SERVER_DIR = resolve(import.meta.dirname, '../..');

/** Create the test database if needed and apply all migrations to it. */
export default async function setup(): Promise<void> {
  const { databaseUrl } = testUrls();
  const target = new URL(databaseUrl);
  const dbName = target.pathname.slice(1);
  const admin = new URL(databaseUrl);
  admin.pathname = '/postgres';

  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (exists.rowCount === 0)
      await client.query(`CREATE DATABASE "${dbName.replaceAll('"', '')}"`);
  } finally {
    await client.end();
  }

  execFileSync(
    process.execPath,
    [resolve(SERVER_DIR, '../../node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    {
      cwd: SERVER_DIR,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    },
  );
}
