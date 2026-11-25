/**
 * Build the sandbox runtime images (D37) for a worker that runs outside Docker Compose.
 * `docker compose up --build` builds the same images itself.
 *
 *   npm run runtimes:build
 *
 * Image names follow the worker: <SANDBOX_IMAGE_PREFIX>-<language>:<SANDBOX_IMAGE_TAG>.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { LANGUAGES } from '../packages/shared/src/constants.js';

const root = resolve(import.meta.dirname, '..');
const prefix = process.env.SANDBOX_IMAGE_PREFIX ?? 'synclab-runtime';
const tag = process.env.SANDBOX_IMAGE_TAG ?? '1.0.0';

for (const language of LANGUAGES) {
  const image = `${prefix}-${language}:${tag}`;
  console.log(`building ${image}`);
  const result = spawnSync(
    'docker',
    ['build', '-t', image, '-f', `runtimes/${language}/Dockerfile`, 'runtimes'],
    { cwd: root, stdio: 'inherit' },
  );
  if (result.status !== 0) {
    console.error(`failed to build ${image}`);
    process.exit(result.status ?? 1);
  }
}
console.log('runtime images are ready');
