import type { ExecutionOutcome, Language } from '@synclab/shared';
import Docker from 'dockerode';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config.js';
import { Executor, imageFor } from '../execute.js';
import { Sandbox, SANDBOX_LABEL, SANDBOX_LABEL_VALUE } from './sandbox.js';

/**
 * Real programs in real containers. Needs Docker and the runtime images
 * (`npm run runtimes:build`); run with `npm run test:sandbox`. Not part of `npm test`.
 */
const config = loadWorkerConfig({
  REDIS_URL: 'redis://unused:6379',
  EXECUTION_TIMEOUT_MS: '3000',
  COMPILE_TIMEOUT_MS: '30000',
});
const docker = new Docker();
const executor = new Executor(new Sandbox(docker), config);
let jobCounter = 0;

const job = (language: Language, source: string, stdin = '') => ({
  roomId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  userName: 'Sandbox test',
  userColor: 0,
  language,
  source,
  stdin,
});

const run = (language: Language, source: string, stdin = ''): Promise<ExecutionOutcome> => {
  jobCounter += 1;
  return executor.execute(`dtest-${String(jobCounter)}`, job(language, source, stdin));
};

async function sandboxContainers(): Promise<number> {
  const list = await docker.listContainers({
    all: true,
    filters: { label: [`${SANDBOX_LABEL}=${SANDBOX_LABEL_VALUE}`] },
  });
  return list.length;
}

beforeAll(async () => {
  for (const language of ['cpp', 'python', 'javascript'] as const) {
    const image = imageFor(config, language);
    await docker
      .getImage(image)
      .inspect()
      .catch(() => {
        throw new Error(`${image} is missing. Run npm run runtimes:build first.`);
      });
  }
});

afterEach(async () => {
  // Every run must clean up after itself, whatever the outcome.
  expect(await sandboxContainers()).toBe(0);
});

describe('programs run in the sandbox', () => {
  it('runs Python with stdin', async () => {
    const o = await run('python', 'name = input()\nprint(f"hello {name}")\n', 'Ada\n');
    expect(o).toMatchObject({ status: 'success', exitCode: 0, stdout: 'hello Ada\n', stderr: '' });
    expect(o.durationMs).toBeGreaterThan(0);
  });

  it('runs JavaScript with stdin', async () => {
    const src =
      'const s = require("fs").readFileSync(0, "utf8").trim();\nconsole.log(s.split(" ").reverse().join(" "));\n';
    const o = await run('javascript', src, 'one two three');
    expect(o).toMatchObject({ status: 'success', stdout: 'three two one\n' });
  });

  it('compiles and runs C++17 with stdin', async () => {
    const src = [
      '#include <iostream>',
      '#include <numeric>',
      '#include <vector>',
      'int main() {',
      '  int n; std::cin >> n;',
      '  std::vector<int> v(n); std::iota(v.begin(), v.end(), 1);',
      '  std::cout << std::accumulate(v.begin(), v.end(), 0) << "\\n";',
      '}',
    ].join('\n');
    const o = await run('cpp', src, '100');
    expect(o).toMatchObject({ status: 'success', stdout: '5050\n' });
  });

  it('reports a C++ compile error with the compiler output', async () => {
    const o = await run('cpp', 'int main() { return x; }');
    expect(o.status).toBe('compile_error');
    expect(o.stderr).toContain("'x' was not declared");
  });

  it('reports runtime errors with stderr and the exit code', async () => {
    const py = await run('python', 'raise ValueError("bad input")');
    expect(py).toMatchObject({ status: 'runtime_error', exitCode: 1 });
    expect(py.stderr).toContain('ValueError: bad input');
    const js = await run('javascript', 'process.exit(3)');
    expect(js).toMatchObject({ status: 'runtime_error', exitCode: 3 });
  });

  it('stops a program at the time limit and keeps its earlier output', async () => {
    const o = await run('python', 'print("started", flush=True)\nwhile True:\n    pass\n');
    expect(o.status).toBe('time_limit');
    expect(o.stdout).toBe('started\n');
    expect(o.message).toBe('Stopped after 3 s.');
  });
});
