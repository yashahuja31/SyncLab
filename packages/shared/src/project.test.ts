import { describe, expect, it } from 'vitest';
import {
  ExecuteRequestSchema,
  extensionOf,
  fileNameError,
  isProjectPath,
  languageForPath,
  projectLayoutError,
  withLanguageExtension,
} from './index.js';

describe('file names and paths', () => {
  it('accepts ordinary source file and folder names', () => {
    for (const name of [
      'main.py',
      'util_2.cpp',
      'README.md',
      '__init__.py',
      'a-b.c.d',
      'Makefile',
    ]) {
      expect(fileNameError(name)).toBeNull();
    }
  });

  it('refuses names that could escape a folder, hide, or act as options', () => {
    for (const name of ['', '.', '..', '.env', '-rf', 'a/b', 'a\\b', 'my file.py', 'ü.py']) {
      expect(fileNameError(name)).not.toBeNull();
    }
    expect(fileNameError('x'.repeat(65))).toContain('64');
  });

  it('checks every segment of a path, and its depth and length', () => {
    expect(isProjectPath('src/lib/util.py')).toBe(true);
    expect(isProjectPath('src//util.py')).toBe(false);
    expect(isProjectPath('../util.py')).toBe(false);
    expect(isProjectPath('/abs.py')).toBe(false);
    expect(isProjectPath(`${'d/'.repeat(8)}f.py`)).toBe(true);
    expect(isProjectPath(`${'d/'.repeat(9)}f.py`)).toBe(false);
    expect(isProjectPath(`${'a'.repeat(60)}/`.repeat(4) + 'f.py')).toBe(false);
  });
});

describe('languages by extension', () => {
  it('maps runnable extensions and leaves the rest as not runnable', () => {
    expect(languageForPath('a/b/main.py')).toBe('python');
    expect(languageForPath('x.MJS')).toBe('javascript');
    expect(languageForPath('sol.cc')).toBe('cpp');
    expect(languageForPath('point.h')).toBeNull();
    expect(languageForPath('Makefile')).toBeNull();
    expect(extensionOf('.hidden')).toBe('');
    expect(extensionOf('dir.v2/file')).toBe('');
  });

  it('swaps a file extension for a language', () => {
    expect(withLanguageExtension('main.py', 'cpp')).toBe('main.cpp');
    expect(withLanguageExtension('solve', 'javascript')).toBe('solve.js');
    expect(withLanguageExtension('a.b.py', 'python')).toBe('a.b.py');
  });
});

describe('projectLayoutError', () => {
  it('finds duplicate paths and files that sit where a folder must be', () => {
    expect(projectLayoutError(['main.py', 'lib/u.py'])).toBeNull();
    expect(projectLayoutError(['main.py', 'main.py'])).toContain('Two files have the path main.py');
    expect(projectLayoutError(['lib', 'lib/u.py'])).toContain('lib is both a file and a folder');
  });
});

describe('ExecuteRequestSchema', () => {
  it('keeps single-file requests working and defaults the project to nothing', () => {
    const parsed = ExecuteRequestSchema.parse({ language: 'python', source: 'print(1)' });
    expect(parsed).toEqual({ language: 'python', source: 'print(1)', stdin: '', files: [] });
  });

  it('accepts a project with an entry file in a folder', () => {
    const parsed = ExecuteRequestSchema.safeParse({
      language: 'cpp',
      entry: 'src/main.cpp',
      source: 'int main(){}',
      files: [{ path: 'src/geo.h', content: '' }],
    });
    expect(parsed.success).toBe(true);
  });

  it('refuses an entry in another language, clashing paths and unsafe paths', () => {
    const issues = (body: object) =>
      ExecuteRequestSchema.safeParse(body).error?.issues.map((i) => i.message) ?? [];
    expect(issues({ language: 'python', entry: 'main.cpp', source: '1' })).toContain(
      'main.cpp is not a Python file.',
    );
    expect(issues({ language: 'javascript', source: '1' })).toEqual([]);
    expect(
      issues({ language: 'python', source: '1', files: [{ path: 'main.py', content: '' }] }),
    ).toContain('Two files have the path main.py. Rename one of them.');
    expect(
      issues({ language: 'python', source: '1', files: [{ path: '../x.py', content: '' }] }).length,
    ).toBeGreaterThan(0);
  });
});
