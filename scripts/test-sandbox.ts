/**
 * Run the sandbox tests: real programs, including hostile ones, in real containers.
 * Needs Docker and the runtime images (`npm run runtimes:build`).
 *
 *   npm run test:sandbox
 *
 * The `sandbox` Vitest project only exists when SYNCLAB_SANDBOX_TESTS=1, so `npm test` (and its
 * coverage, which a --project filter would break) never needs Docker.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const result = spawnSync(
  'npx',
  ['vitest', 'run', '--project', 'sandbox', ...process.argv.slice(2)],
  {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, SYNCLAB_SANDBOX_TESTS: '1' },
  },
);
process.exit(result.status ?? 1);
