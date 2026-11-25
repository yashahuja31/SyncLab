import type { Execution } from '@synclab/shared';
import { describe, expect, it } from 'vitest';
import { formatDuration } from '../lib/time';
import { HISTORY_SIZE, isFinal, upsertExecution } from './executions';

const run = (jobId: string, createdAt: string, over: Partial<Execution> = {}): Execution => ({
  jobId,
  roomId: '00000000-0000-4000-8000-0000000000aa',
  language: 'python',
  entry: 'main.py',
  status: 'queued',
  ranBy: { id: '00000000-0000-4000-8000-000000000001', displayName: 'Ada', avatarColor: 1 },
  exitCode: null,
  stdout: '',
  stderr: '',
  truncated: false,
  durationMs: null,
  message: null,
  createdAt,
  finishedAt: null,
  ...over,
});

describe('run history', () => {
  it('inserts new runs newest first and replaces updates in place', () => {
    let list = upsertExecution(undefined, run('a', '2026-11-25T10:00:00.000Z'));
    list = upsertExecution(list, run('b', '2026-11-25T10:01:00.000Z'));
    list = upsertExecution(list, run('a', '2026-11-25T10:00:00.000Z', { status: 'running' }));
    expect(list.map((r) => `${r.jobId}:${r.status}`)).toEqual(['b:queued', 'a:running']);
  });

  it('never lets a late progress update overwrite a final result', () => {
    const done = run('a', '2026-11-25T10:00:00.000Z', { status: 'success', stdout: 'hi\n' });
    const late = run('a', '2026-11-25T10:00:00.000Z', { status: 'running' });
    const list = upsertExecution([done], late);
    expect(list[0]).toBe(done);
    expect(isFinal(done)).toBe(true);
    expect(isFinal(late)).toBe(false);
  });

  it('keeps at most the history size', () => {
    let list: Execution[] = [];
    for (let i = 0; i < HISTORY_SIZE + 5; i++) {
      const at = new Date(Date.UTC(2026, 10, 25, 10, i)).toISOString();
      list = upsertExecution(list, run(`j${String(i)}`, at));
    }
    expect(list).toHaveLength(HISTORY_SIZE);
    expect(list[0]?.jobId).toBe(`j${String(HISTORY_SIZE + 4)}`);
  });

  it('formats run times', () => {
    expect(formatDuration(340)).toBe('340 ms');
    expect(formatDuration(1250)).toBe('1.25 s');
    expect(formatDuration(12_500)).toBe('12.5 s');
  });
});
