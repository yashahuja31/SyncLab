import { describe, expect, it, vi } from 'vitest';
import { loadWorkerConfig } from './config.js';
import { Executor, imageFor, type SandboxPort } from './execute.js';
import type { ContainerResult, ContainerSpec } from './sandbox/sandbox.js';

const config = loadWorkerConfig({ REDIS_URL: 'redis://localhost:6379' });
const job = (over: Record<string, unknown> = {}) => ({
  roomId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  userName: 'Ada',
  userColor: 1,
  language: 'python',
  source: 'print(input())',
  stdin: 'hello',
  ...over,
});
const ok = (over: Partial<ContainerResult> = {}): ContainerResult => ({
  exitCode: 0,
  stdout: Buffer.from(''),
  stderr: Buffer.from(''),
  timedOut: false,
  oomKilled: false,
  outputExceeded: false,
  durationMs: 5,
  ...over,
});

function fakeSandbox(results: ContainerResult[], images = true) {
  const runs: ContainerSpec[] = [];
  const imageExists = vi.fn(() => Promise.resolve(images));
  const port: SandboxPort = {
    imageExists,
    run: vi.fn((spec: ContainerSpec) => {
      runs.push(spec);
      return Promise.resolve(results.shift() ?? ok());
    }),
  };
  return { port, runs, imageExists };
}

/** File names stored in a tar archive produced by createTar (one header block per file). */
function tarNames(tar: Buffer): string[] {
  const names: string[] = [];
  let offset = 0;
  while (offset + 512 <= tar.length && tar[offset] !== 0) {
    names.push(
      tar
        .subarray(offset, offset + 100)
        .toString('utf8')
        .replace(/\0.*$/s, ''),
    );
    const size = parseInt(tar.subarray(offset + 124, offset + 135).toString(), 8);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

describe('executor', () => {
  it('runs interpreted languages in one container with source and stdin', async () => {
    const { port, runs } = fakeSandbox([ok({ stdout: Buffer.from('hello\n') })]);
    const outcome = await new Executor(port, config).execute('job-1', job());
    expect(outcome).toMatchObject({ status: 'success', stdout: 'hello\n' });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      image: imageFor(config, 'python'),
      args: ['run-python'],
      timeoutMs: config.EXECUTION_TIMEOUT_MS,
      combinedLimit: config.EXECUTION_OUTPUT_LIMIT_BYTES,
    });
    expect(runs[0]?.limits.memoryMb).toBe(config.EXECUTION_MEMORY_MB);
    expect(tarNames(runs[0]?.input ?? Buffer.alloc(0))).toEqual(['main.py', 'input.txt']);
  });

  it('compiles C++ in a separate container with its own limits, then runs the binary', async () => {
    const binary = Buffer.from('\x7fELF binary');
    const { port, runs } = fakeSandbox([
      ok({ stdout: binary }),
      ok({ stdout: Buffer.from('3\n') }),
    ]);
    const outcome = await new Executor(port, config).execute('job-2', job({ language: 'cpp' }));
    expect(outcome.status).toBe('success');
    expect(runs.map((r) => r.args[0])).toEqual(['compile-cpp', 'run-cpp']);
    expect(runs[0]?.timeoutMs).toBe(config.COMPILE_TIMEOUT_MS);
    expect(runs[0]?.limits.memoryMb).toBe(config.COMPILE_MEMORY_MB);
    expect(runs[1]?.limits.memoryMb).toBe(config.EXECUTION_MEMORY_MB);
    expect(tarNames(runs[0]?.input ?? Buffer.alloc(0))).toEqual(['main.cpp']);
    expect(tarNames(runs[1]?.input ?? Buffer.alloc(0))).toEqual(['main', 'input.txt']);
  });

  it('stops after a compile error without starting the program', async () => {
    const { port, runs } = fakeSandbox([
      ok({ exitCode: 1, stderr: Buffer.from('error: expected ;') }),
    ]);
    const outcome = await new Executor(port, config).execute('job-3', job({ language: 'cpp' }));
    expect(outcome).toMatchObject({ status: 'compile_error', stderr: 'error: expected ;' });
    expect(runs).toHaveLength(1);
  });

  it('rejects malformed jobs and missing runtimes without touching Docker containers', async () => {
    const { port, runs } = fakeSandbox([]);
    const bad = await new Executor(port, config).execute('job-4', { language: 'cobol' });
    expect(bad.status).toBe('rejected');
    const missing = fakeSandbox([], false);
    const outcome = await new Executor(missing.port, config).execute('job-5', job());
    expect(outcome).toMatchObject({ status: 'rejected' });
    expect(outcome.message).toContain('Python runtime is not installed');
    expect(runs).toHaveLength(0);
    expect(missing.runs).toHaveLength(0);
  });

  it('checks each image only until it is found', async () => {
    const { port, imageExists } = fakeSandbox([ok(), ok()]);
    const executor = new Executor(port, config);
    await executor.execute('a', job());
    await executor.execute('b', job());
    expect(imageExists).toHaveBeenCalledTimes(1);
  });
});
