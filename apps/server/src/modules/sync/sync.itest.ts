import type { RoomDetail, RoomEvent } from '@synclab/shared';
import { STARTER_TEMPLATES, WS_CLOSE } from '@synclab/shared';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
import {
  insertUpdate,
  issueTicket,
  listen,
  rawClient,
  syncClient,
  updateMessage,
  waitFor,
  type SyncClient,
} from '../../test/ws-clients.js';
import { YjsPersistence } from './persistence.js';

const BASE = {
  YJS_COMPACT_DEBOUNCE_MS: '200',
  YJS_IDLE_EVICT_MS: '300',
  MAX_CONNECTIONS_PER_USER: '4',
  MAX_YJS_UPDATE_BYTES: '4096',
  MAX_SHAPES_PER_ROOM: '3',
  MAX_FILES_PER_ROOM: '3',
};

let ctx: TestContext;
let port: number;
let owner: TestUser;
let editor: TestUser;
let viewer: TestUser;
let room: RoomDetail;
const clients: SyncClient[] = [];

async function setRole(user: TestUser, role: 'editor' | 'viewer'): Promise<void> {
  const res = await ctx.app.inject({
    method: 'PATCH',
    url: `/api/rooms/${room.id}/members/${user.user.id}`,
    headers: auth(owner),
    payload: { role },
  });
  expect(res.statusCode).toBe(200);
}

async function client(user: TestUser): Promise<SyncClient> {
  const c = await syncClient(port, room.id, await issueTicket(ctx, user, room.id));
  clients.push(c);
  return c;
}

beforeEach(async () => {
  ctx = await createTestContext(BASE);
  port = await listen(ctx);
  owner = await registerUser(ctx, 'owner');
  editor = await registerUser(ctx, 'editor');
  viewer = await registerUser(ctx, 'viewer');
  room = await createRoom(ctx, owner);
  await joinRoom(ctx, editor, room);
  await joinRoom(ctx, viewer, room);
  await setRole(viewer, 'viewer');
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.destroy();
  await closeTestContext(ctx);
});

describe('tickets', () => {
  it('rejects missing, unknown and reused tickets with 4401', async () => {
    const none = rawClient(port, 'ws', room.id, '');
    expect((await none.closed).code).toBe(WS_CLOSE.unauthenticated);
    const forged = rawClient(port, 'ws', room.id, 'a'.repeat(43));
    expect((await forged.closed).code).toBe(WS_CLOSE.unauthenticated);
    const ticket = await issueTicket(ctx, owner, room.id);
    const first = rawClient(port, 'ws', room.id, ticket);
    await first.opened;
    const reused = rawClient(port, 'ws', room.id, ticket);
    expect((await reused.closed).code).toBe(WS_CLOSE.unauthenticated);
    first.close();
  });

  it('rejects expired tickets', async () => {
    const short = await createTestContext({ ...BASE, WS_TICKET_TTL_SEC: '1' }, { reset: false });
    try {
      const shortPort = await listen(short);
      const res = await short.app.inject({
        method: 'POST',
        url: `/api/rooms/${room.id}/ws-ticket`,
        headers: auth(owner),
      });
      const { ticket } = res.json<{ ticket: string }>();
      await new Promise((r) => setTimeout(r, 1500));
      const c = rawClient(shortPort, 'ws', room.id, ticket);
      expect((await c.closed).code).toBe(WS_CLOSE.unauthenticated);
    } finally {
      await closeTestContext(short);
    }
  });

  it('binds a ticket to its room and refuses tickets to non-members', async () => {
    const other = await createRoom(ctx, owner, 'Other room');
    const ticket = await issueTicket(ctx, owner, room.id);
    const wrongRoom = rawClient(port, 'ws', other.id, ticket);
    expect((await wrongRoom.closed).code).toBe(WS_CLOSE.forbidden);
    const outsider = await registerUser(ctx, 'outsider');
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/ws-ticket`,
      headers: auth(outsider),
    });
    expect(res.statusCode).toBe(403);
  });

  it('enforces the per-user connection limit with 4429', async () => {
    const open = [];
    for (let i = 0; i < 4; i++) {
      const c = rawClient(port, 'events', room.id, await issueTicket(ctx, editor, room.id));
      await waitFor(() => c.json().length > 0, 3000, 'hello');
      open.push(c);
    }
    const fifth = rawClient(port, 'events', room.id, await issueTicket(ctx, editor, room.id));
    expect((await fifth.closed).code).toBe(WS_CLOSE.tooManyConnections);
    for (const c of open) c.close();
  });
});

describe('document sync', () => {
  it('serves the stored document and converges concurrent edits from two clients', async () => {
    const a = await client(owner);
    const b = await client(editor);
    expect(a.text()).toBe(STARTER_TEMPLATES.python);
    a.doc.getText('monaco').insert(0, '# from owner\n');
    b.doc.getText('monaco').insert(0, '# from editor\n');
    await waitFor(
      () => a.text() === b.text() && a.text().includes('owner') && a.text().includes('editor'),
    );
    expect(ctx.services.sync.room(room.id)?.doc.getText('monaco').toJSON()).toBe(a.text());
  });

  it('answers a sync request that arrives while the room is still loading', async () => {
    let loadStarted!: () => void;
    const started = new Promise<void>((r) => (loadStarted = r));
    // Hold the first database load open, then hand over to the real implementation.
    const spy = vi.spyOn(YjsPersistence.prototype, 'load').mockImplementation(async function (
      this: YjsPersistence,
      roomId: string,
    ) {
      loadStarted();
      await new Promise((r) => setTimeout(r, 300));
      spy.mockRestore();
      return this.load(roomId);
    });
    try {
      const raw = rawClient(port, 'ws', room.id, await issueTicket(ctx, owner, room.id));
      await raw.opened;
      await started;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, 0);
      syncProtocol.writeSyncStep1(encoder, new Y.Doc());
      raw.ws.send(encoding.toUint8Array(encoder));
      const isStep2 = (m: Uint8Array | string) =>
        typeof m !== 'string' && m[0] === 0 && m[1] === syncProtocol.messageYjsSyncStep2;
      await waitFor(() => raw.messages.some(isStep2), 3000, 'sync step 2 reply');
      raw.close();
    } finally {
      spy.mockRestore();
    }
  });

  it('rechecks a member role changed while the room is loading', async () => {
    let releaseLoad!: () => void;
    let signalLoad!: () => void;
    const loading = new Promise<void>((resolve) => (releaseLoad = resolve));
    const started = new Promise<void>((resolve) => (signalLoad = resolve));
    const spy = vi.spyOn(YjsPersistence.prototype, 'load').mockImplementation(async function (
      this: YjsPersistence,
      roomId: string,
    ) {
      signalLoad();
      await loading;
      spy.mockRestore();
      return this.load(roomId);
    });
    const raw = rawClient(port, 'ws', room.id, await issueTicket(ctx, editor, room.id));
    try {
      await raw.opened;
      await started;
      await setRole(editor, 'viewer');
      releaseLoad();
      await waitFor(
        () => (ctx.services.sync.room(room.id)?.connectionsOf(editor.user.id).length ?? 0) === 1,
        5000,
        'revalidated sync connection',
      );
      raw.ws.send(updateMessage(insertUpdate('ROLE-CHANGED-DURING-LOAD')));
      await waitFor(() => {
        const conn = ctx.services.sync.room(room.id)?.connectionsOf(editor.user.id)[0];
        return conn?.droppedWrites === 1;
      });
      expect(ctx.services.sync.room(room.id)?.doc.getText('monaco').toJSON()).not.toContain(
        'ROLE-CHANGED-DURING-LOAD',
      );
    } finally {
      releaseLoad();
      spy.mockRestore();
      raw.close();
    }
  });

  it('bounds messages received while a room is loading', async () => {
    let releaseLoad!: () => void;
    let signalLoad!: () => void;
    const loading = new Promise<void>((resolve) => (releaseLoad = resolve));
    const started = new Promise<void>((resolve) => (signalLoad = resolve));
    const spy = vi.spyOn(YjsPersistence.prototype, 'load').mockImplementation(async function (
      this: YjsPersistence,
      roomId: string,
    ) {
      signalLoad();
      await loading;
      spy.mockRestore();
      return this.load(roomId);
    });
    const raw = rawClient(port, 'ws', room.id, await issueTicket(ctx, owner, room.id));
    try {
      await raw.opened;
      await started;
      for (let i = 0; i < 3; i++) raw.ws.send(new Uint8Array(3000));
      expect((await raw.closed).code).toBe(WS_CLOSE.messageTooLarge);
    } finally {
      releaseLoad();
      spy.mockRestore();
      raw.close();
    }
  });

  it('closes and releases a connection when loading its room fails', async () => {
    const spy = vi
      .spyOn(YjsPersistence.prototype, 'load')
      .mockRejectedValue(new Error('database unavailable'));
    try {
      for (let i = 0; i < 5; i++) {
        const raw = rawClient(port, 'ws', room.id, await issueTicket(ctx, editor, room.id));
        await raw.opened;
        expect((await raw.closed).code).toBe(1011);
      }
    } finally {
      spy.mockRestore();
    }

    const recovered = await client(editor);
    expect(recovered.text()).toBe(STARTER_TEMPLATES.python);
    recovered.destroy();
  });

  it('gives a late joiner the full state, including the whiteboard', async () => {
    const a = await client(owner);
    a.doc.transact(() => {
      a.doc.getText('monaco').insert(0, 'late joiner check\n');
      a.doc.getMap('shapes').set('shp_0001', { id: 'shp_0001', type: 'rect' });
    });
    await waitFor(() => ctx.services.sync.room(room.id)?.doc.getMap('shapes').size === 1);
    const late = await client(editor);
    expect(late.text().startsWith('late joiner check')).toBe(true);
    expect(late.doc.getMap('shapes').get('shp_0001')).toEqual({ id: 'shp_0001', type: 'rect' });
  });

  it('caps the number of shapes per room', async () => {
    const a = await client(owner);
    a.doc.transact(() => {
      for (let i = 0; i < 5; i++) {
        const id = `shp_${String(i).padStart(4, '0')}`;
        a.doc.getMap('shapes').set(id, { id, type: 'rect' });
        a.doc.getArray('zorder').push([id]);
      }
    });
    await waitFor(() => a.doc.getMap('shapes').size === 3, 5000, 'server to trim shapes');
    expect(a.doc.getArray('zorder').length).toBe(3);
  });

  it('caps the number of files and folders per room, dropping the extra files and their text', async () => {
    const a = await client(owner);
    await waitFor(() => a.doc.getMap('files').size === 1); // main.py from the room's creation
    a.doc.transact(() => {
      for (let i = 0; i < 4; i++) {
        const id = `f_${String(i)}`;
        a.doc.getMap('files').set(id, { kind: 'file', name: `f${String(i)}.py`, parentId: null });
        a.doc.getMap('contents').set(id, new Y.Text('x'));
      }
    });
    await waitFor(() => a.doc.getMap('files').size === 3, 5000, 'server to trim files');
    const kept = [...a.doc.getMap('files').keys()].filter((k) => k !== 'main');
    expect([...a.doc.getMap('contents').keys()].sort()).toEqual(kept.sort());
  });

  it('closes connections that send oversized messages with 4413', async () => {
    const c = rawClient(port, 'ws', room.id, await issueTicket(ctx, owner, room.id));
    await c.opened;
    c.ws.send(updateMessage(insertUpdate('x'.repeat(5000))));
    expect((await c.closed).code).toBe(WS_CLOSE.messageTooLarge);
  });

  it('stamps presence with the server-verified identity', async () => {
    const a = await client(owner);
    const b = await client(editor);
    b.provider.awareness.setLocalStateField('user', {
      id: owner.user.id,
      name: 'Impostor',
      color: 1,
    });
    b.provider.awareness.setLocalStateField('cursor', { line: 3 });
    await waitFor(() => {
      const s = a.provider.awareness.getStates().get(b.doc.clientID);
      return s?.cursor !== undefined;
    });
    const seen = a.provider.awareness.getStates().get(b.doc.clientID) as {
      user: { id: string; name: string };
    };
    expect(seen.user).toMatchObject({ id: editor.user.id, name: 'editor' });
  });
});

describe('viewer enforcement (server side)', () => {
  it('drops document writes from a viewer client while still serving it updates', async () => {
    const ed = await client(editor);
    const vw = await client(viewer);
    vw.doc.getText('monaco').insert(0, 'VIEWER WAS HERE\n');
    ed.doc.getText('monaco').insert(0, '# editor edit\n');
    await waitFor(
      () => vw.text().includes('# editor edit'),
      5000,
      'viewer to receive editor update',
    );
    await new Promise((r) => setTimeout(r, 300));
    const server = ctx.services.sync.room(room.id);
    expect(server?.doc.getText('monaco').toJSON()).not.toContain('VIEWER WAS HERE');
    expect(ed.text()).not.toContain('VIEWER WAS HERE');
  });

  it('drops hand-crafted update messages from a raw viewer socket', async () => {
    const raw = rawClient(port, 'ws', room.id, await issueTicket(ctx, viewer, room.id));
    await raw.opened;
    await waitFor(() => (ctx.services.sync.room(room.id)?.connections.size ?? 0) === 1);
    raw.ws.send(updateMessage(insertUpdate('INJECTED')));
    const conn = [...(ctx.services.sync.room(room.id)?.connections ?? [])][0];
    await waitFor(() => (conn?.droppedWrites ?? 0) === 1, 3000, 'write to be dropped');
    expect(ctx.services.sync.room(room.id)?.doc.getText('monaco').toJSON()).not.toContain(
      'INJECTED',
    );
    raw.close();
  });

  it('applies a demotion to live connections immediately and a promotion likewise', async () => {
    const ed = await client(editor);
    const events = rawClient(port, 'events', room.id, await issueTicket(ctx, editor, room.id));
    await waitFor(() => events.json().length > 0);
    await setRole(editor, 'viewer');
    await waitFor(() => events.json().some((e) => (e as RoomEvent).type === 'member-updated'));
    ed.doc.getText('monaco').insert(0, 'AFTER DEMOTION\n');
    await new Promise((r) => setTimeout(r, 300));
    expect(ctx.services.sync.room(room.id)?.doc.getText('monaco').toJSON()).not.toContain(
      'AFTER DEMOTION',
    );
    await setRole(editor, 'editor');
    await waitFor(
      () => events.json().filter((e) => (e as RoomEvent).type === 'member-updated').length === 2,
    );
    const fresh = await client(editor);
    fresh.doc.getText('monaco').insert(0, 'AFTER PROMOTION\n');
    await waitFor(
      () =>
        ctx.services.sync
          .room(room.id)
          ?.doc.getText('monaco')
          .toJSON()
          .includes('AFTER PROMOTION') ?? false,
    );
    events.close();
  });
});

describe('membership changes close live connections', () => {
  it('disconnects a removed member from both channels with 4403', async () => {
    const sync = rawClient(port, 'ws', room.id, await issueTicket(ctx, editor, room.id));
    const events = rawClient(port, 'events', room.id, await issueTicket(ctx, editor, room.id));
    await waitFor(() => events.json().length > 0);
    await sync.opened;
    const res = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/rooms/${room.id}/members/${editor.user.id}`,
      headers: auth(owner),
    });
    expect(res.statusCode).toBe(204);
    expect((await sync.closed).code).toBe(WS_CLOSE.forbidden);
    expect((await events.closed).code).toBe(WS_CLOSE.forbidden);
  });

  it('closes every connection with 4404 when the room is deleted', async () => {
    const a = rawClient(port, 'ws', room.id, await issueTicket(ctx, editor, room.id));
    const ev = rawClient(port, 'events', room.id, await issueTicket(ctx, viewer, room.id));
    await a.opened;
    await waitFor(() => ev.json().length > 0);
    await ctx.app.inject({ method: 'DELETE', url: `/api/rooms/${room.id}`, headers: auth(owner) });
    expect((await a.closed).code).toBe(WS_CLOSE.roomDeleted);
    expect((await ev.closed).code).toBe(WS_CLOSE.roomDeleted);
  });

  it('pushes join and rename events to the events channel', async () => {
    const ev = rawClient(port, 'events', room.id, await issueTicket(ctx, owner, room.id));
    await waitFor(() => ev.json().length > 0);
    expect(ev.json()[0]).toEqual({
      type: 'hello',
      roomId: room.id,
      userId: owner.user.id,
      role: 'owner',
    });
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}`,
      headers: auth(owner),
      payload: { name: 'Renamed' },
    });
    await waitFor(() => ev.json().some((e) => (e as RoomEvent).type === 'room-renamed'));
    ev.close();
  });
});

describe('project tree', () => {
  it('gives a room made before projects a file tree on load, keeping its code, and saves it', async () => {
    // Replace the stored document with one from before projects: code and language only.
    const legacy = new Y.Doc();
    legacy.getText('monaco').insert(0, 'print("old room")');
    legacy.getMap('meta').set('language', 'python');
    await ctx.db.yjsUpdate.deleteMany({ where: { roomId: room.id } });
    await ctx.db.yjsSnapshot.update({
      where: { roomId: room.id },
      data: { state: new Uint8Array(Y.encodeStateAsUpdate(legacy)), lastUpdateId: 0n },
    });

    const a = await client(owner);
    await waitFor(() => a.doc.getMap('files').size === 1, 5000, 'the tree to arrive');
    expect(a.doc.getMap('files').get('main')).toEqual({
      kind: 'file',
      name: 'main.py',
      parentId: null,
    });
    expect(a.text()).toBe('print("old room")');

    await ctx.services.sync.room(room.id)?.persistNow();
    const loaded = await new YjsPersistence(ctx.db, {
      warn: () => undefined,
      error: () => undefined,
    }).load(room.id);
    expect(loaded?.doc.getMap('files').get('main')).toMatchObject({ name: 'main.py' });
    expect(loaded?.doc.getMap('meta').get('project')).toBe(true);
  });

  it('syncs new files and folders, with their text, between members', async () => {
    const a = await client(owner);
    const b = await client(editor);
    a.doc.transact(() => {
      a.doc.getMap('files').set('f_dir', { kind: 'folder', name: 'lib', parentId: null });
      a.doc.getMap('files').set('f_util', { kind: 'file', name: 'util.py', parentId: 'f_dir' });
      a.doc.getMap('contents').set('f_util', new Y.Text('def f(): pass'));
    });
    await waitFor(() => b.doc.getMap('files').size === 3, 5000, 'files to reach the editor');
    const text = b.doc.getMap('contents').get('f_util');
    expect(text instanceof Y.Text ? text.toJSON() : null).toBe('def f(): pass');
  });
});

describe('persistence', () => {
  it('survives a server restart without losing edits', async () => {
    const a = await client(owner);
    a.doc.getText('monaco').insert(0, '# persisted across restart\n');
    a.doc.getMap('shapes').set('shp_keep', { id: 'shp_keep', type: 'ellipse' });
    await waitFor(() => ctx.services.sync.room(room.id)?.doc.getMap('shapes').size === 1);
    for (const c of clients.splice(0)) c.destroy();
    await ctx.app.close();

    const restarted = await createTestContext(BASE, { reset: false });
    try {
      const p2 = await listen(restarted);
      const res = await restarted.app.inject({
        method: 'POST',
        url: `/api/rooms/${room.id}/ws-ticket`,
        headers: auth(owner),
      });
      const b = await syncClient(p2, room.id, res.json<{ ticket: string }>().ticket);
      expect(b.text().startsWith('# persisted across restart')).toBe(true);
      expect(b.doc.getMap('shapes').get('shp_keep')).toEqual({ id: 'shp_keep', type: 'ellipse' });
      b.destroy();
    } finally {
      await closeTestContext(restarted);
    }
  });

  it('compacts updates into a snapshot and evicts idle rooms from memory', async () => {
    const a = await client(owner);
    for (let i = 0; i < 20; i++) {
      a.doc.getText('monaco').insert(0, `${String(i)} `);
      await new Promise((r) => setTimeout(r, 5));
    }
    await waitFor(
      () =>
        ctx.services.sync.room(room.id)?.doc.getText('monaco').toJSON().startsWith('19 ') ?? false,
    );
    a.destroy();
    clients.splice(0);
    await waitFor(() => ctx.services.sync.room(room.id) === undefined, 5000, 'idle eviction');
    const snapshot = await ctx.db.yjsSnapshot.findUniqueOrThrow({ where: { roomId: room.id } });
    expect(
      await ctx.db.yjsUpdate.count({
        where: { roomId: room.id, id: { lte: snapshot.lastUpdateId } },
      }),
    ).toBe(0);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, snapshot.state);
    expect(doc.getText('monaco').toJSON().startsWith('19 18 17')).toBe(true);
  });
});
