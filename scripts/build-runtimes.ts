/**
 * Build the sandbox runtime images (D37) for a worker that runs outside Docker Compose.
 * `docker compose up --build` builds the same images itself.
 *
 *   npm run runtimes:build
 *
 * Image names follow the worker: <SANDBOX_IMAGE_PREFIX>-<runtime>:<SANDBOX_IMAGE_TAG>. Pass runtime names
 * to build only those, e.g. `npm run runtimes:build -- go rust`.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { RUNTIMES } from '../packages/shared/src/constants.js';

const root = resolve(import.meta.dirname, '..');
const prefix = process.env.SANDBOX_IMAGE_PREFIX ?? 'synclab-runtime';
const tag = process.env.SANDBOX_IMAGE_TAG ?? '1.1.0';

const wanted = process.argv.slice(2);
const unknown = wanted.filter((w) => !(RUNTIMES as readonly string[]).includes(w));
if (unknown.length > 0) {
  console.error(`unknown runtime: ${unknown.join(', ')} (known: ${RUNTIMES.join(', ')})`);
  process.exit(1);
}

for (const runtime of RUNTIMES.filter((r) => wanted.length === 0 || wanted.includes(r))) {
  const image = `${prefix}-${runtime}:${tag}`;
  console.log(`building ${image}`);
  const result = spawnSync(
    'docker',
    ['build', '-t', image, '-f', `runtimes/${runtime}/Dockerfile`, 'runtimes'],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error(`failed to build ${image}`);
    process.exit(result.status ?? 1);
  }
}
console.log('runtime images are ready');
