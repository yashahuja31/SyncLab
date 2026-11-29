import { DEFAULT_LIMITS } from '@synclab/shared';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const csv = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0),
);

/** Treat `KEY=` (empty) in .env the same as an unset variable. */
const blankAsUndefined = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema);

const int = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  TERMINAL_SECRET: blankAsUndefined(z.string().min(32).optional()),
  TERMINAL_BROKER_URL: z.url().default('http://127.0.0.1:9470'),
  AI_CREDENTIALS_KEY: blankAsUndefined(
    z
      .string()
      .refine(
        (value) => Buffer.from(value, 'base64').byteLength === 32,
        'AI_CREDENTIALS_KEY must be base64 for exactly 32 random bytes',
      )
      .optional(),
  ),
  ACCESS_TOKEN_TTL_SEC: int(900),
  REFRESH_TOKEN_TTL_DAYS: int(14),
  WS_TICKET_TTL_SEC: int(30),
  COOKIE_SECURE: bool.default(false),
  // Interactive API docs at /docs. Off in production unless asked for: they map every endpoint.
  API_DOCS: bool.optional(),
  CORS_ORIGINS: csv.default(['http://localhost:3000']),
  TRUST_PROXY: bool.default(false),
  BODY_LIMIT_BYTES: int(256 * 1024),
  MAX_MEMBERS_PER_ROOM: int(DEFAULT_LIMITS.maxMembersPerRoom),
  MAX_ROOMS_PER_USER: int(DEFAULT_LIMITS.maxRoomsPerUser),
  MAX_YJS_UPDATE_BYTES: int(DEFAULT_LIMITS.maxYjsUpdateBytes),
  MAX_SHAPES_PER_ROOM: int(DEFAULT_LIMITS.maxShapesPerRoom),
  MAX_FILES_PER_ROOM: int(DEFAULT_LIMITS.maxFilesPerRoom),
  MAX_CONNECTIONS_PER_USER: int(DEFAULT_LIMITS.maxConnectionsPerUser),
  MAX_SOURCE_BYTES: int(DEFAULT_LIMITS.maxSourceBytes),
  MAX_STDIN_BYTES: int(DEFAULT_LIMITS.maxStdinBytes),
  MAX_QUEUED_JOBS_PER_ROOM: int(DEFAULT_LIMITS.maxQueuedJobsPerRoom),
  WS_MAX_MESSAGES_PER_SEC: int(60),
  LOGIN_MAX_FAILURES: int(5),
  LOGIN_LOCKOUT_SEC: int(900),
  AUTH_RATE_PER_MIN: int(10),
  REFRESH_RATE_PER_MIN: int(60),
  REST_RATE_PER_MIN: int(300),
  EXECUTE_RATE_PER_MIN: int(20),
  DEFAULT_JOIN_ROLE: z.enum(['editor', 'viewer']).default('editor'),
  EXECUTION_RETENTION_SEC: int(3600),
  EXECUTION_HISTORY_LIMIT: int(20),
  EXECUTION_SLOT_TTL_SEC: int(300),
  YJS_COMPACT_EVERY_UPDATES: int(200),
  YJS_COMPACT_DEBOUNCE_MS: int(10_000),
  YJS_IDLE_EVICT_MS: int(60_000),
  CLERK_SECRET_KEY: blankAsUndefined(
    z.string().startsWith('sk_', 'CLERK_SECRET_KEY must start with sk_').optional(),
  ),
  CLERK_JWT_KEY: blankAsUndefined(z.string().optional()),
  CLERK_AUTHORIZED_PARTIES: blankAsUndefined(csv.optional()),
});

export type Limits = {
  maxMembersPerRoom: number;
  maxRoomsPerUser: number;
  maxYjsUpdateBytes: number;
  maxShapesPerRoom: number;
  maxFilesPerRoom: number;
  maxConnectionsPerUser: number;
  maxSourceBytes: number;
  maxStdinBytes: number;
  maxQueuedJobsPerRoom: number;
  wsMaxMessagesPerSec: number;
  loginMaxFailures: number;
  loginLockoutSec: number;
  authRatePerMin: number;
  refreshRatePerMin: number;
  restRatePerMin: number;
  executeRatePerMin: number;
};

export type Config = {
  env: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: string;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  terminalSecret: string | undefined;
  terminalBrokerUrl: string;
  aiCredentialsKey: string | undefined;
  accessTokenTtlSec: number;
  refreshTokenTtlDays: number;
  wsTicketTtlSec: number;
  cookieSecure: boolean;
  corsOrigins: string[];
  trustProxy: boolean;
  /** Serve the OpenAPI document and Swagger UI at /docs. */
  apiDocs: boolean;
  bodyLimitBytes: number;
  limits: Limits;
  defaultJoinRole: 'editor' | 'viewer';
  execution: { retentionSec: number; historyLimit: number; slotTtlSec: number };
  yjs: { compactEveryUpdates: number; compactDebounceMs: number; idleEvictMs: number };
  /** Optional Clerk sign-in (D25). Null when CLERK_SECRET_KEY is not set. */
  clerk: { secretKey: string; jwtKey: string | undefined; authorizedParties: string[] } | null;
};

export class ConfigError extends Error {}

/** Parse and validate environment variables. Throws ConfigError listing every problem. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new ConfigError(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === 'production' && !e.COOKIE_SECURE) {
    throw new ConfigError('COOKIE_SECURE must be true in production');
  }
  return {
    env: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    jwtSecret: e.JWT_SECRET,
    terminalSecret: e.TERMINAL_SECRET,
    terminalBrokerUrl: e.TERMINAL_BROKER_URL,
    aiCredentialsKey: e.AI_CREDENTIALS_KEY,
    accessTokenTtlSec: e.ACCESS_TOKEN_TTL_SEC,
    refreshTokenTtlDays: e.REFRESH_TOKEN_TTL_DAYS,
    wsTicketTtlSec: e.WS_TICKET_TTL_SEC,
    cookieSecure: e.COOKIE_SECURE,
    corsOrigins: e.CORS_ORIGINS,
    trustProxy: e.TRUST_PROXY,
    apiDocs: e.API_DOCS ?? e.NODE_ENV !== 'production',
    bodyLimitBytes: e.BODY_LIMIT_BYTES,
    limits: {
      maxMembersPerRoom: e.MAX_MEMBERS_PER_ROOM,
      maxRoomsPerUser: e.MAX_ROOMS_PER_USER,
      maxYjsUpdateBytes: e.MAX_YJS_UPDATE_BYTES,
      maxShapesPerRoom: e.MAX_SHAPES_PER_ROOM,
      maxFilesPerRoom: e.MAX_FILES_PER_ROOM,
      maxConnectionsPerUser: e.MAX_CONNECTIONS_PER_USER,
      maxSourceBytes: e.MAX_SOURCE_BYTES,
      maxStdinBytes: e.MAX_STDIN_BYTES,
      maxQueuedJobsPerRoom: e.MAX_QUEUED_JOBS_PER_ROOM,
      wsMaxMessagesPerSec: e.WS_MAX_MESSAGES_PER_SEC,
      loginMaxFailures: e.LOGIN_MAX_FAILURES,
      loginLockoutSec: e.LOGIN_LOCKOUT_SEC,
      authRatePerMin: e.AUTH_RATE_PER_MIN,
      refreshRatePerMin: e.REFRESH_RATE_PER_MIN,
      restRatePerMin: e.REST_RATE_PER_MIN,
      executeRatePerMin: e.EXECUTE_RATE_PER_MIN,
    },
    defaultJoinRole: e.DEFAULT_JOIN_ROLE,
    execution: {
      retentionSec: e.EXECUTION_RETENTION_SEC,
      historyLimit: e.EXECUTION_HISTORY_LIMIT,
      slotTtlSec: e.EXECUTION_SLOT_TTL_SEC,
    },
    yjs: {
      compactEveryUpdates: e.YJS_COMPACT_EVERY_UPDATES,
      compactDebounceMs: e.YJS_COMPACT_DEBOUNCE_MS,
      idleEvictMs: e.YJS_IDLE_EVICT_MS,
    },
    clerk: e.CLERK_SECRET_KEY
      ? {
          secretKey: e.CLERK_SECRET_KEY,
          // PEM keys in .env are usually written on one line with literal "\n" sequences.
          jwtKey: e.CLERK_JWT_KEY?.replaceAll('\\n', '\n'),
          authorizedParties: e.CLERK_AUTHORIZED_PARTIES ?? e.CORS_ORIGINS,
        }
      : null,
  };
}
