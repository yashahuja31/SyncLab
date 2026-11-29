import type { Language, Role } from '@synclab/shared';
import { loadConfig } from '../config.js';
import { createDb, type Db } from '../lib/db.js';
import { hashPassword } from '../modules/auth/password.js';
import { newInviteCode } from '../modules/auth/tokens.js';
import { reactEntry, reactFiles } from './react-demo.js';
import { binarySearchSketch, createSeedDocState, DEMO_CODE } from './seed-doc.js';

/** Demo accounts for evaluation. Their password is documented in README.md and docs/DEPLOYMENT.md. */
const DEMO_USERS = [
  { username: 'ada', displayName: 'Ada Lovelace', avatarColor: 0 },
  { username: 'grace', displayName: 'Grace Hopper', avatarColor: 3 },
  { username: 'alan', displayName: 'Alan Turing', avatarColor: 5 },
] as const;

type DemoUser = (typeof DEMO_USERS)[number]['username'];

type DemoRoom = {
  name: string;
  owner: DemoUser;
  members: [DemoUser, Exclude<Role, 'owner'>][];
  code: string;
  language: Language;
  sketch?: boolean;
  files?: Record<string, string>;
};

const DEMO_ROOMS: DemoRoom[] = [
  {
    name: 'React click counter',
    owner: 'ada',
    members: [
      ['grace', 'editor'],
      ['alan', 'editor'],
    ],
    code: reactEntry,
    language: 'javascript',
    files: reactFiles,
  },
  {
    name: 'Demo: Binary search',
    owner: 'ada',
    members: [
      ['grace', 'editor'],
      ['alan', 'viewer'],
    ],
    code: DEMO_CODE.binarySearch,
    language: 'python',
    sketch: true,
  },
  {
    name: 'Graph algorithms lab',
    owner: 'grace',
    members: [
      ['ada', 'editor'],
      ['alan', 'editor'],
    ],
    code: DEMO_CODE.bfs,
    language: 'cpp',
  },
  {
    name: 'Interview practice',
    owner: 'alan',
    members: [['ada', 'viewer']],
    code: DEMO_CODE.twoSum,
    language: 'javascript',
  },
  {
    name: 'Hackathon: route planner',
    owner: 'ada',
    members: [['grace', 'editor']],
    code: DEMO_CODE.routes,
    language: 'python',
  },
];

/** Idempotent: creates whichever demo users and rooms are missing, never duplicates. */
async function seed(db: Db, password: string): Promise<string> {
  const ids = new Map<DemoUser, string>();
  let createdUsers = 0;
  let passwordHash: string | undefined;
  for (const u of DEMO_USERS) {
    const existing = await db.user.findUnique({
      where: { username: u.username },
      select: { id: true },
    });
    if (existing) {
      ids.set(u.username, existing.id);
      continue;
    }
    passwordHash ??= await hashPassword(password);
    const created = await db.user.create({
      data: {
        ...u,
        email: `${u.username}@demo.synclab.local`,
        passwordHash,
        preferences: { create: {} },
      },
    });
    ids.set(u.username, created.id);
    createdUsers += 1;
  }
  const id = (u: DemoUser): string => {
    const value = ids.get(u);
    if (!value) throw new Error(`demo user ${u} missing`);
    return value;
  };

  let createdRooms = 0;
  for (const r of DEMO_ROOMS) {
    const ownerId = id(r.owner);
    if (await db.room.findFirst({ where: { name: r.name, ownerId }, select: { id: true } }))
      continue;
    await db.room.create({
      data: {
        name: r.name,
        ownerId,
        inviteCode: newInviteCode(),
        members: {
          create: [
            { userId: ownerId, role: 'owner' },
            ...r.members.map(([u, role]) => ({ userId: id(u), role })),
          ],
        },
        snapshot: {
          create: {
            state: createSeedDocState(
              r.code,
              r.language,
              r.sketch ? binarySearchSketch(ownerId) : [],
              r.files,
            ),
          },
        },
      },
    });
    createdRooms += 1;
  }
  return createdUsers + createdRooms === 0
    ? 'demo data already present'
    : `created ${String(createdUsers)} demo users and ${String(createdRooms)} demo rooms`;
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
