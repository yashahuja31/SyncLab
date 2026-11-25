import { randomUUID } from 'node:crypto';
import {
  EXECUTION_QUEUE,
  type Execution,
  type ExecutionOutcome,
  type RoomDetail,
  type RoomEvent,
} from '@synclab/shared';
import { Queue, Worker } from 'bullmq';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  createRoom,
  createTestContext,
  joinRoom,
  registerUser,
  type TestContext,
  type TestUser,
} from '../../test/harness.js';
import { issueTicket, listen, rawClient, waitFor, type RawClient } from '../../test/ws-clients.js';

/**
 * The API side of code execution against real Redis/BullMQ. A small in-test worker stands in for
 * the sandbox (the sandbox itself is covered by the worker's own tests), so this exercises the
 * queue-to-worker path, admission limits, history and the push to every member.
 */
let ctx: TestContext;
let port: number;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let room: RoomDetail;
let worker: Worker | undefined;
const sockets: RawClient[] = [];

const success: ExecutionOutcome = {
  status: 'success',
  exitCode: 0,
  stdout: 'hello\n',
  stderr: '',
  truncated: false,
  durationMs: 12,
  message: null,
};

function startWorker(process: (data: unknown) => Promise<ExecutionOutcome>): Worker {
  worker = new Worker(EXECUTION_QUEUE, (job) => process(job.data), {
    connection: { url: ctx.config.redisUrl, maxRetriesPerRequest: null },
  });
  return worker;
}

const run = (user: TestUser, payload: object = { language: 'python', source: 'print("hello")' }) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/rooms/${room.id}/execute`,
    headers: auth(user),
    payload,
  });

async function events(user: TestUser): Promise<RawClient> {
  const c = rawClient(port, 'events', room.id, await issueTicket(ctx, user, room.id));
  sockets.push(c);
  await waitFor(() => c.json().length > 0); // hello
  return c;
}

const executionEvents = (c: RawClient): Execution[] =>
  c
    .json()
    .filter(
      (e): e is Extract<RoomEvent, { type: 'execution' }> => (e as RoomEvent).type === 'execution',
    )
    .map((e) => e.execution);

beforeEach(async () => {
  ctx = await createTestContext({ MAX_QUEUED_JOBS_PER_ROOM: '2', MAX_SOURCE_BYTES: '64' });
  port = await listen(ctx);
  owner = await registerUser(ctx, 'owner');
  editor = await registerUser(ctx, 'editor');
  viewer = await registerUser(ctx, 'viewer');
  room = await createRoom(ctx, owner);
  await joinRoom(ctx, editor, room);
  await joinRoom(ctx, viewer, room);
  const res = await ctx.app.inject({
    method: 'PATCH',
    url: `/api/rooms/${room.id}/members/${viewer.user.id}`,
    headers: auth(owner),
    payload: { role: 'viewer' },
  });
  expect(res.statusCode).toBe(200);
});

afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  await worker?.close();
  worker = undefined;
  await closeTestContext(ctx);
});

describe('POST /api/rooms/:id/execute', () => {
  it('queues the run, and every member sees it queued, running and finished', async () => {
    const watchers = [await events(owner), await events(viewer)];
    startWorker(() => Promise.resolve(success));
    const res = await run(editor);
    expect(res.statusCode).toBe(202);
    const { jobId } = res.json<{ jobId: string }>();
    for (const w of watchers) {
      await waitFor(
        () => executionEvents(w).some((e) => e.jobId === jobId && e.status === 'success'),
        5000,
        'the result to be pushed',
      );
      const statuses = executionEvents(w).map((e) => e.status);
      expect(statuses[0]).toBe('queued');
      const final = executionEvents(w).find((e) => e.status === 'success');
      expect(final).toMatchObject({
        jobId,
        roomId: room.id,
        language: 'python',
        stdout: 'hello\n',
        durationMs: 12,
        ranBy: { id: editor.user.id, displayName: editor.user.displayName },
      });
      expect(final?.finishedAt).not.toBeNull();
    }
  });

  it('serves history newest first, and single runs only to members', async () => {
    startWorker(() => Promise.resolve(success));
    const first = (await run(owner)).json<{ jobId: string }>().jobId;
    await waitFor(async () => {
      const r = await ctx.app.inject({
        method: 'GET',
        url: `/api/executions/${first}`,
        headers: auth(owner),
      });
      return r.json<Execution>().status === 'success';
    });
    const second = (await run(editor)).json<{ jobId: string }>().jobId;

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}/executions`,
      headers: auth(viewer),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json<Execution[]>().map((e) => e.jobId)).toEqual([second, first]);
    expect(JSON.stringify(list.json())).not.toContain('print("hello")'); // source is not echoed

    const outsider = await registerUser(ctx, 'outsider');
    const hidden = await ctx.app.inject({
      method: 'GET',
      url: `/api/executions/${first}`,
      headers: auth(outsider),
    });
    expect(hidden.statusCode).toBe(404);
    const history = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}/executions`,
      headers: auth(outsider),
    });
    expect(history.statusCode).toBe(403);
  });

  it('refuses viewers, unsupported languages and oversized source', async () => {
    expect((await run(viewer)).statusCode).toBe(403);
    const lang = await run(editor, { language: 'cobol', source: 'DISPLAY 1' });
    expect(lang.statusCode).toBe(400);
    const big = await run(editor, { language: 'python', source: 'x'.repeat(65) });
    expect(big.statusCode).toBe(400);
    expect(big.json<{ error: { code: string } }>().error.code).toBe('source_too_large');
    const empty = await run(editor, { language: 'python', source: '' });
    expect(empty.statusCode).toBe(400);
  });

  it('allows one unfinished run per user and a limited queue per room', async () => {
    // No worker yet: runs stay queued.
    expect((await run(editor)).statusCode).toBe(202);
    const again = await run(editor);
    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: { code: string } }>().error.code).toBe('run_in_progress');
    expect((await run(owner)).statusCode).toBe(202);
    const third = await registerUser(ctx, 'third');
    await joinRoom(ctx, third, room);
    const full = await run(third);
    expect(full.statusCode).toBe(429);
    expect(full.json<{ error: { code: string } }>().error.code).toBe('room_queue_full');

    // Once the runs finish, the slots are released.
    const watcher = await events(owner);
    startWorker(() => Promise.resolve(success));
    // Exactly two results: a run that finishes before its "running" notice is handled must still be
    // announced once (it used to be announced twice, which made this wait time out).
    await waitFor(
      () => executionEvents(watcher).filter((e) => e.status === 'success').length === 2,
      5000,
    );
    await waitFor(
      async () => (await run(editor)).statusCode === 202,
      3000,
      'the slot to be released',
    );
  });

  it('reports a crashed runner as an internal error and frees the slot', async () => {
    const watcher = await events(editor);
    startWorker(() => Promise.reject(new Error('docker went away')));
    const { jobId } = (await run(editor)).json<{ jobId: string }>();
    await waitFor(
      () =>
        executionEvents(watcher).some((e) => e.jobId === jobId && e.status === 'internal_error'),
      5000,
    );
    const final = executionEvents(watcher).find((e) => e.status === 'internal_error');
    expect(final?.message).not.toContain('docker'); // internals are not leaked
    await waitFor(
      async () => (await run(editor)).statusCode === 202,
      3000,
      'the slot to be released',
    );
  });
});

describe('project runs', () => {
  const getRun = async (jobId: string) =>
    (
      await ctx.app.inject({
        method: 'GET',
        url: `/api/executions/${jobId}`,
        headers: auth(owner),
      })
    ).json<Execution>();

  it('hands the entry file and the rest of the project to the worker', async () => {
    const seen: unknown[] = [];
    startWorker((data) => {
      seen.push(data);
      return Promise.resolve(success);
    });
    const res = await run(editor, {
      language: 'python',
      entry: 'app/main.py',
      source: 'import u',
      files: [{ path: 'lib/u.py', content: 'x = 1' }],
    });
    expect(res.statusCode).toBe(202);
    const { jobId } = res.json<{ jobId: string }>();
    await waitFor(async () => (await getRun(jobId)).status === 'success');
    expect(seen[0]).toMatchObject({
      language: 'python',
      entry: 'app/main.py',
      source: 'import u',
      files: [{ path: 'lib/u.py', content: 'x = 1' }],
    });
    expect((await getRun(jobId)).entry).toBe('app/main.py');
  });

  it('names the default entry file for single-file runs', async () => {
    const res = await run(editor, { language: 'javascript', source: 'console.log(1)' });
    expect(res.statusCode).toBe(202);
    expect((await getRun(res.json<{ jobId: string }>().jobId)).entry).toBe('main.js');
  });

  it('refuses unsafe or clashing paths, a mismatched entry and projects over the size limit', async () => {
    const escape = await run(editor, {
      language: 'python',
      source: 'print(1)',
      files: [{ path: '../evil.py', content: '' }],
    });
    expect(escape.statusCode).toBe(400);

    const clash = await run(editor, {
      language: 'python',
      source: 'print(1)',
      files: [{ path: 'main.py', content: '' }],
    });
    expect(clash.statusCode).toBe(400);
    expect(clash.body).toContain('Two files have the path main.py');

    const folderClash = await run(editor, {
      language: 'python',
      entry: 'a/main.py',
      source: 'print(1)',
      files: [{ path: 'a', content: '' }],
    });
    expect(folderClash.statusCode).toBe(400);

    const wrongEntry = await run(editor, { language: 'python', entry: 'main.js', source: '1' });
    expect(wrongEntry.statusCode).toBe(400);
    expect(wrongEntry.body).toContain('main.js is not a Python file');

    // MAX_SOURCE_BYTES is 64 here: each file fits, the project does not.
    const big = await run(editor, {
      language: 'python',
      source: 'x'.repeat(40),
      files: [{ path: 'b.py', content: 'y'.repeat(40) }],
    });
    expect(big.statusCode).toBe(400);
    const { error } = big.json<{ error: { code: string; message: string } }>();
    expect(error.code).toBe('source_too_large');
    expect(error.message).toContain('The project is larger than');
  });

  it('answers bad project paths with validation_failed, naming the field', async () => {
    const cases: [object, string][] = [
      [{ language: 'python', entry: '../main.py', source: 'print(1)' }, 'entry'],
      [{ language: 'python', entry: '/main.py', source: 'print(1)' }, 'entry'],
      [
        { language: 'python', source: 'print(1)', files: [{ path: 'a/../b.py', content: '' }] },
        'files.0.path',
      ],
      [
        { language: 'python', source: 'print(1)', files: [{ path: '.env', content: '' }] },
        'files.0.path',
      ],
      [
        {
          language: 'python',
          source: 'print(1)',
          files: Array.from({ length: 201 }, (_, i) => ({ path: `f${String(i)}.py`, content: '' })),
        },
        'files',
      ],
    ];
    for (const [payload, field] of cases) {
      const res = await run(editor, payload);
      expect(res.statusCode, JSON.stringify(payload).slice(0, 80)).toBe(400);
      const { error } = res.json<{
        error: { code: string; details?: { path: string; message: string }[] };
      }>();
      expect(error.code).toBe('validation_failed');
      expect(error.details?.map((d) => d.path)).toContain(field);
    }
  });

  it('lists the entry file of each run in the room history', async () => {
    const res = await run(editor, {
      language: 'javascript',
      entry: 'src/app.js',
      source: 'console.log(1)',
    });
    expect(res.statusCode).toBe(202);
    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}/executions`,
      headers: auth(viewer),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json<Execution[]>()[0]).toMatchObject({
      jobId: res.json<{ jobId: string }>().jobId,
      entry: 'src/app.js',
    });
  });

  it('serves runs queued before projects existed with the default entry file', async () => {
    const queue = new Queue(EXECUTION_QUEUE, {
      connection: { url: ctx.config.redisUrl, maxRetriesPerRequest: null },
    });
    try {
      // The job data of the previous release: no entry and no files.
      const jobId = randomUUID();
      await queue.add(
        'run',
        {
          roomId: room.id,
          userId: owner.user.id,
          userName: owner.user.displayName,
          userColor: owner.user.avatarColor,
          language: 'cpp',
          source: 'int main() {}',
          stdin: '',
        },
        { jobId },
      );
      const got = await getRun(jobId);
      expect(got).toMatchObject({ jobId, language: 'cpp', entry: 'main.cpp', status: 'queued' });
    } finally {
      await queue.obliterate({ force: true });
      await queue.close();
    }
  });
});
