import { loadConfig } from '../config.js';
import { createDb, type Db } from '../lib/db.js';
import { hashPassword } from '../modules/auth/password.js';
import { newInviteCode } from '../modules/auth/tokens.js';
import { createSeedDocState } from './seed-doc.js';

/** Demo accounts for evaluation. Their shared password is documented in README and docs/DEMO.md. */
const DEMO_USERS = [
  { username: 'ada', displayName: 'Ada Lovelace', avatarColor: 0 },
  { username: 'grace', displayName: 'Grace Hopper', avatarColor: 3 },
  { username: 'alan', displayName: 'Alan Turing', avatarColor: 5 },
] as const;

const DEMO_ROOM_NAME = 'Demo: Binary search';

async function seed(db: Db, password: string): Promise<string> {
  if (await db.user.findUnique({ where: { username: 'ada' } })) return 'demo data already present';
  const passwordHash = await hashPassword(password);
  const users = [];
  for (const u of DEMO_USERS) {
    users.push(
      await db.user.create({
        data: {
          ...u,
          email: `${u.username}@demo.synclab.local`,
          passwordHash,
          preferences: { create: {} },
        },
      }),
    );
  }
  const [ada, grace, alan] = users;
  if (!ada || !grace || !alan) throw new Error('demo users missing');
  await db.room.create({
    data: {
      name: DEMO_ROOM_NAME,
      ownerId: ada.id,
      inviteCode: newInviteCode(),
      members: {
        create: [
          { userId: ada.id, role: 'owner' },
          { userId: grace.id, role: 'editor' },
          { userId: alan.id, role: 'viewer' },
        ],
      },
      snapshot: { create: { state: createSeedDocState() } },
    },
  });
  return `created ${String(users.length)} demo users and "${DEMO_ROOM_NAME}"`;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDb(config.databaseUrl);
  try {
    if (process.env.SEED_DEMO_DATA === 'false') {
      console.warn('seed: SEED_DEMO_DATA=false, skipping');
      return;
    }
    const message = await seed(db, process.env.SEED_DEMO_PASSWORD ?? 'synclab-demo-2026');
    console.warn(`seed: ${message}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
