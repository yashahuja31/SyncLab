import {
  ExecutionJobDataSchema,
  LANGUAGE_LABELS,
  LANGUAGE_RUNTIMES,
  defaultEntry,
  languageForPath,
  projectLayoutError,
  type ExecutionOutcome,
  type Language,
  type ProjectFile,
} from '@synclab/shared';
import type { WorkerConfig } from './config.js';
import { classifyCompile, classifyRun, rejected } from './sandbox/outcome.js';
import type { ContainerResult, ContainerSpec, SandboxLimits } from './sandbox/sandbox.js';
import { createTar, type TarEntry } from './sandbox/tar.js';

/** The part of the sandbox the executor needs; tests substitute a fake. */
export type SandboxPort = {
  imageExists(image: string): Promise<boolean>;
  run(spec: ContainerSpec): Promise<ContainerResult>;
};

/** Largest compile output (an archive of the program) accepted from the compile step. */
const BINARY_LIMIT_BYTES = 32 * 1024 * 1024;
const COMPILER_OUTPUT_LIMIT_BYTES = 64 * 1024;
const TMPFS_MB = 64;
const COMPILE_TMPFS_MB = 256;
/** The project is unpacked here, inside the job directory; input.txt sits beside it. */
const PROJECT_DIR = 'src';
/** Name of the compile step's output inside the run step's archive; the runner unpacks it. */
const COMPILED_ARCHIVE = 'out.tar';

/** Tar entries for the project under `src/`: every folder first, then the files. */
export function projectEntries(files: ProjectFile[]): TarEntry[] {
  const folders = new Set<string>([PROJECT_DIR]);
  for (const f of files) {
    const parts = f.path.split('/');
    for (let i = 1; i < parts.length; i++)
      folders.add(`${PROJECT_DIR}/${parts.slice(0, i).join('/')}`);
  }
  return [
    ...[...folders].sort().map((name): TarEntry => ({ type: 'dir', name })),
    ...files.map((f): TarEntry => ({
      name: `${PROJECT_DIR}/${f.path}`,
      data: Buffer.from(f.content, 'utf8'),
    })),
  ];
}

/** Files that define their own entry point; linking a second one would fail. */
const DEFINES_MAIN: Partial<Record<Language, RegExp>> = {
  cpp: /\bmain\s*\(/,
  c: /\bmain\s*\(/,
  go: /\bfunc\s+main\s*\(/,
  csharp: /\bstatic\b[^;{}()]*\bMain\s*\(/,
};

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/**
 * Source files compiled with the entry file (D38, D39): the entry plus every other file of the same
 * language that does not define its own entry point, so a room can keep one contest solution per
 * file next to shared helpers. Go compiles one package, so only files in the entry's folder count
 * (test files excluded). Rust and Java find the other files themselves from the entry.
 */
export function compileUnits(language: Language, entry: string, files: ProjectFile[]): string[] {
  const definesMain = DEFINES_MAIN[language];
  const helpers = definesMain
    ? files
        .filter((f) => f.path !== entry && languageForPath(f.path) === language)
        .filter(
          (f) =>
            language !== 'go' ||
            (folderOf(f.path) === folderOf(entry) && !f.path.endsWith('_test.go')),
        )
        .filter((f) => !definesMain.test(f.content))
        .map((f) => f.path)
    : [];
  return [entry, ...helpers].map((p) => `./${p}`);
}

const JAVA_PACKAGE = /^\s*package\s+([A-Za-z_][\w.]*)\s*;/m;
const JAVA_CLASS = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/;

/** The class Java runs: the entry file's name, inside the package the file declares. */
export function javaMainClass(entry: string, source: string): string | null {
  const name = entry.slice(entry.lastIndexOf('/') + 1).replace(/\.java$/, '');
  const pkg = JAVA_PACKAGE.exec(source)?.[1];
  const qualified = pkg ? `${pkg}.${name}` : name;
  return JAVA_CLASS.test(qualified) ? qualified : null;
}

/** How a language is built and started: runner arguments for each step. */
type Plan = { compile: string[] | null; run: string[] };

function planFor(
  language: Language,
  entry: string,
  source: string,
  files: ProjectFile[],
): Plan | string {
  const units = () => compileUnits(language, entry, files);
  switch (language) {
    case 'python':
    case 'javascript':
    case 'typescript':
    case 'php':
      return { compile: null, run: [`run-${language}`, `./${entry}`] };
    case 'cpp':
    case 'c':
    case 'go':
      return { compile: [`compile-${language}`, ...units()], run: ['run-native'] };
    case 'rust':
      return { compile: ['compile-rust', `./${entry}`], run: ['run-native'] };
    case 'csharp':
      return { compile: ['compile-csharp', ...units()], run: ['run-csharp'] };
    case 'java': {
      const mainClass = javaMainClass(entry, source);
      if (!mainClass) return `${entry} does not name a Java class that can be run.`;
      return { compile: ['compile-java', `./${entry}`], run: ['run-java', mainClass] };
    }
  }
}

/** Docker image of a language's runtime (C uses the C++ image, TypeScript the JavaScript one). */
export function imageFor(config: WorkerConfig, language: Language): string {
  return `${config.SANDBOX_IMAGE_PREFIX}-${LANGUAGE_RUNTIMES[language]}:${config.SANDBOX_IMAGE_TAG}`;
}

/** Longest a single job can take, used for BullMQ's lock and the orphan reaper. */
export function maxJobMs(config: WorkerConfig): number {
  return config.COMPILE_TIMEOUT_MS + config.EXECUTION_TIMEOUT_MS;
}

export class Executor {
  private readonly knownImages = new Set<string>();

  constructor(
    private readonly sandbox: SandboxPort,
    private readonly config: WorkerConfig,
  ) {}

  /** Run one job. Program failures are outcomes; only infrastructure failures throw. */
  async execute(jobId: string, data: unknown): Promise<ExecutionOutcome> {
    const parsed = ExecutionJobDataSchema.safeParse(data);
    if (!parsed.success) return rejected('The run request was malformed.');
    const { language, source, stdin, files } = parsed.data;
    const entry = parsed.data.entry ?? defaultEntry(language);
    const project = [{ path: entry, content: source }, ...files];
    const layout = projectLayoutError(project.map((f) => f.path));
    if (layout) return rejected(layout);
    if (languageForPath(entry) !== language) {
      return rejected(`${entry} is not a ${LANGUAGE_LABELS[language]} file.`);
    }
    const plan = planFor(language, entry, source, files);
    if (typeof plan === 'string') return rejected(plan);
    const sources = projectEntries(project);

    const image = imageFor(this.config, language);
    if (!(await this.hasImage(image))) {
      return rejected(`The ${LANGUAGE_LABELS[language]} runtime is not installed on this server.`);
    }

    const input: TarEntry = { name: 'input.txt', data: Buffer.from(stdin, 'utf8') };
    if (!plan.compile) {
      return this.runProgram(jobId, image, plan.run, createTar([...sources, input]));
    }

    const compiled = await this.sandbox.run({
      jobId,
      image,
      args: plan.compile,
      input: createTar(sources),
      timeoutMs: this.config.COMPILE_TIMEOUT_MS,
      stdoutLimit: BINARY_LIMIT_BYTES,
      stderrLimit: COMPILER_OUTPUT_LIMIT_BYTES,
      combinedLimit: BINARY_LIMIT_BYTES + COMPILER_OUTPUT_LIMIT_BYTES,
      limits: this.limits(this.config.COMPILE_MEMORY_MB, COMPILE_TMPFS_MB),
    });
    const failed = classifyCompile(compiled, {
      timeoutMs: this.config.COMPILE_TIMEOUT_MS,
      memoryMb: this.config.COMPILE_MEMORY_MB,
      outputLimitBytes: COMPILER_OUTPUT_LIMIT_BYTES,
      binaryLimitBytes: BINARY_LIMIT_BYTES,
    });
    if (failed) return failed;
    // The compile step sends its output folder back as an archive; the run step unpacks it.
    const archive = createTar([
      ...sources,
      { name: COMPILED_ARCHIVE, data: compiled.stdout },
      input,
    ]);
    const outcome = await this.runProgram(jobId, image, plan.run, archive);
    // Warnings from a successful compile are still useful next to a runtime error.
    const warnings = compiled.stderr.toString('utf8');
    return warnings && outcome.status !== 'success'
      ? { ...outcome, stderr: `${warnings}${outcome.stderr}` }
      : outcome;
  }

  private async runProgram(
    jobId: string,
    image: string,
    args: string[],
    input: Buffer,
  ): Promise<ExecutionOutcome> {
    const limit = this.config.EXECUTION_OUTPUT_LIMIT_BYTES;
    const result = await this.sandbox.run({
      jobId,
      image,
      args,
      input,
      timeoutMs: this.config.EXECUTION_TIMEOUT_MS,
      stdoutLimit: limit,
      stderrLimit: limit,
      combinedLimit: limit,
      limits: this.limits(this.config.EXECUTION_MEMORY_MB, TMPFS_MB),
    });
    return classifyRun(result, {
      timeoutMs: this.config.EXECUTION_TIMEOUT_MS,
      memoryMb: this.config.EXECUTION_MEMORY_MB,
      outputLimitBytes: limit,
    });
  }

  private limits(memoryMb: number, tmpfsMb: number): SandboxLimits {
    return {
      memoryMb,
      cpus: this.config.EXECUTION_CPUS,
      pidsLimit: this.config.EXECUTION_PIDS_LIMIT,
      tmpfsMb,
      runtime: this.config.SANDBOX_RUNTIME,
    };
  }

  private async hasImage(image: string): Promise<boolean> {
    if (this.knownImages.has(image)) return true;
    const exists = await this.sandbox.imageExists(image);
    if (exists) this.knownImages.add(image);
    return exists;
  }
}
