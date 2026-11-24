import { defineConfig } from 'vitest/config';

const conditions = ['development', 'node'];

const nodeProject = (name: string, root: string, include: string[], extra: object = {}) => ({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['development'] } },
  test: { name, root, include, environment: 'node' as const, ...extra },
});

export default defineConfig({
  test: {
    projects: [
      nodeProject('shared', './packages/shared', ['src/**/*.test.ts']),
      nodeProject('server-unit', './apps/server', ['src/**/*.test.ts']),
      nodeProject('server-int', './apps/server', ['src/**/*.itest.ts'], {
        globalSetup: ['./src/test/global-setup.ts'],
        fileParallelism: false,
        testTimeout: 30_000,
        hookTimeout: 30_000,
      }),
      nodeProject('worker-unit', './apps/worker', ['src/**/*.test.ts']),
      {
        resolve: { conditions: ['development', 'browser', 'module', 'import', 'default'] },
        test: {
          name: 'web',
          root: './apps/web',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
        },
      },
    ],
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      include: ['packages/shared/src/**', 'apps/server/src/**'],
      exclude: [
        '**/*.test.ts',
        '**/*.itest.ts',
        '**/generated/**',
        '**/test/**',
        'apps/server/src/index.ts',
      ],
      thresholds: { lines: 80, functions: 80, statements: 80, branches: 70 },
    },
  },
});
