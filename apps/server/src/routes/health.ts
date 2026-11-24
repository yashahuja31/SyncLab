import type { FastifyInstance } from 'fastify';

export type ReadinessCheck = { name: string; check: () => Promise<void> };

const CHECK_TIMEOUT_MS = 2000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new Error(`timed out after ${ms} ms`));
    }, ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err: unknown) => {
        clearTimeout(t);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

/** Liveness (/health) never touches dependencies; readiness (/ready) checks each one. */
export function registerHealthRoutes(
  app: FastifyInstance,
  checks: ReadinessCheck[],
  isShuttingDown: () => boolean,
): void {
  app.get(
    '/health',
    { logLevel: 'warn', config: { rateLimit: false }, schema: { hide: true } },
    () => ({ status: 'ok' }),
  );

  app.get(
    '/ready',
    { logLevel: 'warn', config: { rateLimit: false }, schema: { hide: true } },
    async (_req, reply) => {
      if (isShuttingDown()) {
        return reply.code(503).send({ status: 'shutting_down', checks: {} });
      }
      const results: Record<string, string> = {};
      await Promise.all(
        checks.map(async ({ name, check }) => {
          try {
            await withTimeout(check(), CHECK_TIMEOUT_MS);
            results[name] = 'ok';
          } catch (err) {
            results[name] = err instanceof Error ? err.message : 'failed';
          }
        }),
      );
      const ok = Object.values(results).every((r) => r === 'ok');
      return reply
        .code(ok ? 200 : 503)
        .send({ status: ok ? 'ok' : 'unavailable', checks: results });
    },
  );
}
