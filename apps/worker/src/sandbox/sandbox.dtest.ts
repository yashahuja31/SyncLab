import {
  LANGUAGE_FILENAMES,
  LANGUAGE_LABELS,
  LANGUAGES,
  STARTER_TEMPLATES,
  type ExecutionOutcome,
  type Language,
} from '@synclab/shared';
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
  COMPILE_TIMEOUT_MS: '20000',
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

/**
 * Memory bombs get the production time limit: on a busy machine, filling 256 MB at 0.5 CPU can take
 * longer than the 3 s used elsewhere, and the run would then end at the time limit first.
 */
const memoryExecutor = new Executor(
  new Sandbox(docker),
  loadWorkerConfig({ REDIS_URL: 'redis://unused:6379', COMPILE_TIMEOUT_MS: '20000' }),
);
const runUntilMemoryLimit = (language: Language, source: string): Promise<ExecutionOutcome> => {
  jobCounter += 1;
  return memoryExecutor.execute(`dtest-${String(jobCounter)}`, job(language, source));
};

async function sandboxContainers(): Promise<number> {
  const list = await docker.listContainers({
    all: true,
    filters: { label: [`${SANDBOX_LABEL}=${SANDBOX_LABEL_VALUE}`] },
  });
  return list.length;
}

beforeAll(async () => {
  for (const language of LANGUAGES) {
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

  it('runs a Python project: imports from the root and the entry folder, reads data files', async () => {
    jobCounter += 1;
    const o = await executor.execute(`dtest-${String(jobCounter)}`, {
      ...job(
        'python',
        'from lib.text import shout\nfrom near import n\nprint(shout(open("data/words.txt").read().strip()), n)\n',
      ),
      entry: 'app/main.py',
      files: [
        { path: 'lib/__init__.py', content: '' },
        { path: 'lib/text.py', content: 'def shout(s):\n    return s.upper()\n' },
        { path: 'app/near.py', content: 'n = 7\n' },
        { path: 'data/words.txt', content: 'hello project\n' },
      ],
    });
    expect(o).toMatchObject({ status: 'success', stdout: 'HELLO PROJECT 7\n', stderr: '' });
  });

  it('runs a JavaScript project that requires its own modules', async () => {
    jobCounter += 1;
    const o = await executor.execute(`dtest-${String(jobCounter)}`, {
      ...job('javascript', 'const { add } = require("./lib/math");\nconsole.log(add(2, 3));\n'),
      entry: 'src/index.js',
      files: [{ path: 'src/lib/math.js', content: 'exports.add = (a, b) => a + b;\n' }],
    });
    expect(o).toMatchObject({ status: 'success', stdout: '5\n' });
  });

  it('builds a C++ project from its helper sources and headers, leaving out other solutions', async () => {
    jobCounter += 1;
    const o = await executor.execute(`dtest-${String(jobCounter)}`, {
      ...job(
        'cpp',
        '#include <iostream>\n#include "geo/point.h"\nint main() { std::cout << dist2(3, 4) << "\\n"; }\n',
      ),
      entry: 'a.cpp',
      files: [
        { path: 'geo/point.h', content: '#pragma once\nint dist2(int x, int y);\n' },
        {
          path: 'geo/point.cpp',
          content: '#include "point.h"\nint dist2(int x, int y) { return x * x + y * y; }\n',
        },
        { path: 'b.cpp', content: 'int main() { return 1; }\n' },
      ],
    });
    expect(o).toMatchObject({ status: 'success', stdout: '25\n' });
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

describe('every language', () => {
  // The starter template of each language reads a name and greets it.
  for (const language of LANGUAGES) {
    it(`runs the ${LANGUAGE_LABELS[language]} starter template`, async () => {
      jobCounter += 1;
      const o = await executor.execute(`dtest-${String(jobCounter)}`, {
        ...job(language, STARTER_TEMPLATES[language], 'Ada\n'),
        entry: LANGUAGE_FILENAMES[language],
      });
      expect(o).toMatchObject({ status: 'success', stdout: 'Hello, Ada!\n' });
    });
  }

  it('reports a compile error for each compiled language', async () => {
    const broken: [Language, string, string][] = [
      ['c', 'main.c', 'int main(void) { return x; }'],
      ['java', 'Main.java', 'public class Main { public static void main(String[] a) { x(); } }'],
      ['csharp', 'Program.cs', 'class Program { static void Main() { x(); } }'],
      ['go', 'main.go', 'package main\nfunc main() { x() }\n'],
      ['rust', 'main.rs', 'fn main() { x(); }'],
    ];
    for (const [language, entry, source] of broken) {
      jobCounter += 1;
      const o = await executor.execute(`dtest-${String(jobCounter)}`, {
        ...job(language, source),
        entry,
      });
      expect(o.status, language).toBe('compile_error');
      expect(o.stderr.length, language).toBeGreaterThan(0);
    }
  });

  it('runs projects in Java (packages), Go (helpers), C# (helpers), C and TypeScript', async () => {
    const projects: [Language, string, string, { path: string; content: string }[], string][] = [
      [
        'java',
        'com/acme/App.java',
        'package com.acme;\nimport com.acme.util.Text;\npublic class App { public static void main(String[] a) { System.out.println(Text.shout("hi")); } }\n',
        [
          {
            path: 'com/acme/util/Text.java',
            content:
              'package com.acme.util;\npublic class Text { public static String shout(String s) { return s.toUpperCase(); } }\n',
          },
        ],
        'HI\n',
      ],
      [
        'go',
        'main.go',
        'package main\nimport "fmt"\nfunc main() { fmt.Println(twice(21)) }\n',
        [
          { path: 'util.go', content: 'package main\nfunc twice(x int) int { return 2 * x }\n' },
          { path: 'other.go', content: 'package main\nfunc main() {}\n' },
        ],
        '42\n',
      ],
      [
        'csharp',
        'Program.cs',
        'class Program { static void Main() { System.Console.WriteLine(Helper.Two() + 1); } }\n',
        [
          { path: 'Helper.cs', content: 'static class Helper { public static int Two() => 2; }\n' },
          { path: 'Other.cs', content: 'class Other { static void Main() {} }\n' },
        ],
        '3\n',
      ],
      [
        'c',
        'main.c',
        '#include <stdio.h>\n#include "lib/math.h"\nint main(void) { printf("%d\\n", twice(4)); return 0; }\n',
        [
          { path: 'lib/math.h', content: 'int twice(int x);\n' },
          {
            path: 'lib/math.c',
            content: '#include "math.h"\nint twice(int x) { return 2 * x; }\n',
          },
        ],
        '8\n',
      ],
      [
        'typescript',
        'main.ts',
        'import { Color } from "./color.ts";\nconsole.log(Color[Color.Green]);\n',
        [{ path: 'color.ts', content: 'export enum Color { Red, Green }\n' }],
        'Green\n',
      ],
    ];
    for (const [language, entry, source, files, expected] of projects) {
      jobCounter += 1;
      const o = await executor.execute(`dtest-${String(jobCounter)}`, {
        ...job(language, source),
        entry,
        files,
      });
      expect(o, language).toMatchObject({ status: 'success', stdout: expected });
    }
  });
});

describe('hostile programs are contained', () => {
  it('memory bomb: stopped at the memory limit', async () => {
    const o = await runUntilMemoryLimit(
      'python',
      'chunks = []\nwhile True:\n    chunks.append(bytearray(16 * 1024 * 1024))\n',
    );
    expect(o.status).toBe('memory_limit');
  });

  it('memory bomb in C++: stopped at the memory limit', async () => {
    const src = [
      '#include <cstring>',
      '#include <vector>',
      'int main() {',
      '  std::vector<char*> keep;',
      '  for (;;) { char* p = new char[16 << 20]; std::memset(p, 1, 16 << 20); keep.push_back(p); }',
      '}',
    ].join('\n');
    expect((await runUntilMemoryLimit('cpp', src)).status).toBe('memory_limit');
  });

  it('fork bomb: the process limit holds and the run ends at the time limit', async () => {
    const src = ['#include <unistd.h>', 'int main() { for (;;) fork(); }'].join('\n');
    const o = await run('cpp', src);
    expect(o.status).toBe('time_limit');
  });

  it('fork bomb in Python: cannot exceed the process limit', async () => {
    const src = [
      'import os',
      'children = 0',
      'try:',
      '    while True:',
      '        if os.fork() == 0:',
      '            import time; time.sleep(30)',
      '        children += 1',
      'except OSError as e:',
      '    print("stopped after", children, "children:", e.strerror, flush=True)',
      '    os._exit(0)',
    ].join('\n');
    const o = await run('python', src);
    expect(o.status).toBe('success');
    const m = /stopped after (\d+) children/.exec(o.stdout);
    expect(m).not.toBeNull();
    expect(Number(m?.[1])).toBeLessThan(config.EXECUTION_PIDS_LIMIT);
  });

  it('network: there is no network inside the sandbox', async () => {
    const src = [
      'import socket',
      's = socket.socket()',
      's.settimeout(3)',
      's.connect(("1.1.1.1", 80))',
    ].join('\n');
    const o = await run('python', src);
    expect(o.status).toBe('runtime_error');
    // musl reports ENETUNREACH as "Network unreachable"; glibc as "Network is unreachable".
    expect(o.stderr).toMatch(/Network (is )?unreachable|No route to host/);
    const dns = await run(
      'javascript',
      'require("dns").lookup("example.com", (e) => { console.log(e ? e.code : "resolved"); });',
    );
    expect(dns.stdout.trim()).not.toBe('resolved');
  });

  it('filesystem: the root filesystem is read-only, even where the user could write', async () => {
    const o = await run('python', 'open("/usr/local/bin/synclab-run", "a").write("pwned")');
    expect(o.status).toBe('runtime_error');
    expect(o.stderr).toMatch(/Read-only file system|Permission denied/);
    const tmp = await run(
      'python',
      'open("/tmp/ok.txt", "w").write("fine")\nprint("tmp is writable")',
    );
    expect(tmp.stdout).toBe('tmp is writable\n');
  });

  it('privileges: runs as nobody with no capabilities', async () => {
    const src = [
      'import os',
      'print(os.getuid(), os.getgid())',
      'caps = [l for l in open("/proc/self/status") if l.startswith("CapEff")][0]',
      'print(caps.split()[1])',
    ].join('\n');
    const o = await run('python', src);
    expect(o.stdout).toBe('65534 65534\n0000000000000000\n');
  });

  it('huge output: stopped at the output limit with the first part kept', async () => {
    const o = await run('python', 'while True:\n    print("y" * 1000)\n');
    expect(o.status).toBe('output_limit');
    expect(o.truncated).toBe(true);
    expect(Buffer.byteLength(o.stdout)).toBeLessThanOrEqual(config.EXECUTION_OUTPUT_LIMIT_BYTES);
    expect(o.stdout.startsWith('y'.repeat(1000))).toBe(true);
  });

  it('compile bomb: the compiler is stopped by the compile limits', async () => {
    const o = await run('cpp', '#include </dev/zero>\nint main() {}');
    expect(['time_limit', 'memory_limit']).toContain(o.status);
    expect(o.message).toMatch(/Compil|compiler/);
  });

  it('reading past the input fails instead of hanging', async () => {
    const o = await run('python', 'input()\ninput()', 'only one line\n');
    expect(o.status).toBe('runtime_error');
    expect(o.stderr).toContain('EOFError');
  });
});
