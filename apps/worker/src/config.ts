import { z } from 'zod';

const int = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  REDIS_URL: z.url(),
  DOCKER_HOST: z.string().default(''),
  SANDBOX_RUNTIME: z.enum(['runc', 'runsc']).default('runc'),
  SANDBOX_IMAGE_PREFIX: z.string().default('synclab-runtime'),
  SANDBOX_IMAGE_TAG: z.string().default('1.1.0'),
  WORKER_CONCURRENCY: int(2),
  EXECUTION_TIMEOUT_MS: int(10_000),
  COMPILE_TIMEOUT_MS: int(15_000),
  EXECUTION_MEMORY_MB: int(256),
  COMPILE_MEMORY_MB: int(512),
  EXECUTION_CPUS: z.coerce.number().positive().max(4).default(0.5),
  EXECUTION_PIDS_LIMIT: int(64),
  EXECUTION_OUTPUT_LIMIT_BYTES: int(64 * 1024),
  EXECUTION_RETENTION_SEC: int(3600),
  REAPER_INTERVAL_MS: int(60_000),
  METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(9465),
});

export type WorkerConfig = z.infer<typeof EnvSchema>;

/** Parse and validate the worker environment. Throws with every problem listed. */
export function loadWorkerConfig(source: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid worker configuration:\n${issues}`);
  }
  return parsed.data;
}
