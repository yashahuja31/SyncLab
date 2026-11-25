import { describe, expect, it, vi } from 'vitest';
import { FILE_NAME_MAX, isProjectPath, PROJECT_PATH_MAX } from '@synclab/shared';
import { loadWorkerConfig } from './config.js';
import { compileUnits, Executor, imageFor, javaMainClass, type SandboxPort } from './execute.js';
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
      args: ['run-python', './main.py'],
      timeoutMs: config.EXECUTION_TIMEOUT_MS,
      combinedLimit: config.EXECUTION_OUTPUT_LIMIT_BYTES,
    });
    expect(runs[0]?.limits.memoryMb).toBe(config.EXECUTION_MEMORY_MB);
    expect(tarNames(runs[0]?.input ?? Buffer.alloc(0))).toEqual([
      'src/',
      'src/main.py',
      'input.txt',
    ]);
  });

  it('compiles C++ in a separate container with its own limits, then runs the binary', async () => {
    const binary = Buffer.from('\x7fELF binary');
    const { port, runs } = fakeSandbox([
      ok({ stdout: binary }),
      ok({ stdout: Buffer.from('3\n') }),
    ]);
    const outcome = await new Executor(port, config).execute('job-2', job({ language: 'cpp' }));
    expect(outcome.status).toBe('success');
    expect(runs.map((r) => r.args)).toEqual([['compile-cpp', './main.cpp'], ['run-native']]);
    expect(runs[0]?.timeoutMs).toBe(config.COMPILE_TIMEOUT_MS);
    expect(runs[0]?.limits.memoryMb).toBe(config.COMPILE_MEMORY_MB);
    expect(runs[1]?.limits.memoryMb).toBe(config.EXECUTION_MEMORY_MB);
    expect(tarNames(runs[0]?.input ?? Buffer.alloc(0))).toEqual(['src/', 'src/main.cpp']);
    expect(tarNames(runs[1]?.input ?? Buffer.alloc(0))).toEqual([
      'src/',
      'src/main.cpp',
      'out.tar',
      'input.txt',
    ]);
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

  it('sends the whole project and runs the entry file from its path', async () => {
    const { port, runs } = fakeSandbox([ok()]);
    await new Executor(port, config).execute(
      'job-6',
      job({
        entry: 'app/main.py',
        source: 'from lib.util import twice\nprint(twice(2))',
        files: [
          { path: 'lib/util.py', content: 'def twice(x):\n    return 2 * x\n' },
          { path: 'lib/__init__.py', content: '' },
          { path: 'data/words.txt', content: 'a b c' },
        ],
      }),
    );
    expect(runs[0]?.args).toEqual(['run-python', './app/main.py']);
    expect(tarNames(runs[0]?.input ?? Buffer.alloc(0))).toEqual([
      'src/',
      'src/app/',
      'src/data/',
      'src/lib/',
      'src/app/main.py',
      'src/lib/util.py',
      'src/lib/__init__.py',
      'src/data/words.txt',
      'input.txt',
    ]);
  });

  it('links C++ helpers but not other files that define main', async () => {
    const { port, runs } = fakeSandbox([ok({ stdout: Buffer.from('bin') }), ok()]);
    await new Executor(port, config).execute(
      'job-7',
      job({
        language: 'cpp',
        entry: 'a.cpp',
        source: '#include "geo/point.h"\nint main() { return 0; }',
        files: [
          { path: 'geo/point.h', content: 'int dist();' },
          { path: 'geo/point.cpp', content: 'int dist() { return 1; }' },
          { path: 'b.cpp', content: 'int main () { return 1; }' },
          { path: 'notes.txt', content: 'main(' },
        ],
      }),
    );
    expect(runs[0]?.args).toEqual(['compile-cpp', './a.cpp', './geo/point.cpp']);
    expect(compileUnits('cpp', 'a.cpp', [{ path: 'x.cc', content: 'int domain(int);' }])).toEqual([
      './a.cpp',
      './x.cc',
    ]);
  });

  it('rejects projects that cannot be written out, without starting a container', async () => {
    const { port, runs } = fakeSandbox([]);
    const executor = new Executor(port, config);
    const clash = await executor.execute(
      'job-8',
      job({ files: [{ path: 'main.py/x.py', content: '' }] }),
    );
    expect(clash).toMatchObject({ status: 'rejected' });
    expect(clash.message).toContain('both a file and a folder');
    const wrongLanguage = await executor.execute('job-9', job({ entry: 'main.js' }));
    expect(wrongLanguage).toMatchObject({ status: 'rejected' });
    const escape = await executor.execute(
      'job-10',
      job({ files: [{ path: '../etc/passwd', content: '' }] }),
    );
    expect(escape).toMatchObject({ status: 'rejected', message: 'The run request was malformed.' });
    expect(runs).toHaveLength(0);
  });

  it('writes out a file at the longest path the API accepts', async () => {
    // Two 64-character folders and a 50-character file name: 180 characters, PROJECT_PATH_MAX.
    // Under src/ it still has a slash that splits it into a ustar prefix (<= 155) and name (<= 100).
    const long = [
      'a'.repeat(FILE_NAME_MAX),
      'b'.repeat(FILE_NAME_MAX),
      `${'d'.repeat(47)}.py`,
    ].join('/');
    expect(long).toHaveLength(PROJECT_PATH_MAX);
    expect(isProjectPath(long)).toBe(true);
    const { port, runs } = fakeSandbox([ok()]);
    const outcome = new Executor(port, config).execute(
      'job-11',
      job({ files: [{ path: long, content: 'x = 1' }] }),
    );
    await expect(outcome).resolves.toMatchObject({ status: 'success' });
    expect(runs).toHaveLength(1);
  });

  it('plans each language: interpreted ones run directly, compiled ones build first', async () => {
    const cases = [
      {
        language: 'typescript',
        entry: 'main.ts',
        image: 'javascript',
        steps: [['run-typescript', './main.ts']],
      },
      { language: 'php', entry: 'main.php', image: 'php', steps: [['run-php', './main.php']] },
      {
        language: 'c',
        entry: 'main.c',
        image: 'cpp',
        steps: [['compile-c', './main.c'], ['run-native']],
      },
      {
        language: 'rust',
        entry: 'main.rs',
        image: 'rust',
        steps: [['compile-rust', './main.rs'], ['run-native']],
      },
      {
        language: 'go',
        entry: 'main.go',
        image: 'go',
        steps: [['compile-go', './main.go'], ['run-native']],
      },
      {
        language: 'csharp',
        entry: 'Program.cs',
        image: 'csharp',
        steps: [['compile-csharp', './Program.cs'], ['run-csharp']],
      },
      {
        language: 'java',
        entry: 'Main.java',
        image: 'java',
        steps: [
          ['compile-java', './Main.java'],
          ['run-java', 'Main'],
        ],
      },
    ] as const;
    for (const c of cases) {
      const { port, runs } = fakeSandbox([ok({ stdout: Buffer.from('out') }), ok()]);
      const outcome = await new Executor(port, config).execute(
        `plan-${c.language}`,
        job({ language: c.language, entry: c.entry, source: 'x' }),
      );
      expect(outcome.status).toBe('success');
      expect(runs.map((r) => r.args)).toEqual(c.steps);
      expect(runs[0]?.image).toBe(
        `${config.SANDBOX_IMAGE_PREFIX}-${c.image}:${config.SANDBOX_IMAGE_TAG}`,
      );
    }
  });

  it('picks compile units per language', () => {
    const files = [
      { path: 'util.go', content: 'package main\nfunc helper() {}' },
      { path: 'other.go', content: 'package main\nfunc main() {}' },
      { path: 'util_test.go', content: 'package main' },
      { path: 'sub/deep.go', content: 'package sub' },
      { path: 'Helper.cs', content: 'static class Helper { public static int Two() => 2; }' },
      { path: 'Other.cs', content: 'class Other { static void Main() {} }' },
      { path: 'lib.c', content: 'int twice(int x) { return 2 * x; }' },
    ];
    expect(compileUnits('go', 'main.go', files)).toEqual(['./main.go', './util.go']);
    expect(compileUnits('csharp', 'Program.cs', files)).toEqual(['./Program.cs', './Helper.cs']);
    expect(compileUnits('c', 'main.c', files)).toEqual(['./main.c', './lib.c']);
    expect(compileUnits('rust', 'main.rs', files)).toEqual(['./main.rs']);
  });

  it('runs the Java class named by the entry file and its package', async () => {
    expect(javaMainClass('Main.java', 'public class Main {}')).toBe('Main');
    expect(javaMainClass('com/acme/App.java', 'package com.acme;\nclass App {}')).toBe(
      'com.acme.App',
    );
    expect(javaMainClass('Main.java', 'package bad-name;')).toBe('Main');
    const { port, runs } = fakeSandbox([]);
    const outcome = await new Executor(port, config).execute(
      'java-bad',
      job({ language: 'java', entry: 'my-app.java', source: 'class X {}' }),
    );
    expect(outcome).toMatchObject({ status: 'rejected' });
    expect(outcome.message).toContain('does not name a Java class');
    expect(runs).toHaveLength(0);
  });

  it('checks each image only until it is found', async () => {
    const { port, imageExists } = fakeSandbox([ok(), ok()]);
    const executor = new Executor(port, config);
    await executor.execute('a', job());
    await executor.execute('b', job());
    expect(imageExists).toHaveBeenCalledTimes(1);
  });
});
