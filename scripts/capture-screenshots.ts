/**
 * Figure-ready screenshots of the running app, signed in as the seeded demo users.
 *
 *   1. Start the stack: `npm run dev` (or the dev server + API), with the demo seed loaded.
 *   2. `npm run screenshots` (SCREENSHOT_BASE_URL defaults to http://localhost:3000).
 *
 * Writes docs/screenshots/<screen>-<desktop|phone>-<light|dark>.png, and the landing page hero
 * images apps/web/public/screenshots/app-<light|dark>.png and its tour images tour-<screen>-<theme>.png. Fails if any page logs a console error
 * (except where a screen deliberately shows an error response, e.g. "no access").
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { WebSocket } from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { binarySearchSketch } from '../apps/server/src/scripts/seed-doc.js';

const BASE = process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:3000';
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? 'synclab-demo-2026';
const ROOT = resolve(import.meta.dirname, '..');
const OUT = resolve(ROOT, 'docs/screenshots');
const HERO = resolve(ROOT, 'apps/web/public/screenshots');
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
] as const;
const THEMES = ['light', 'dark'] as const;
/** Screens also published for the landing page's product tour (apps/web/public/screenshots). */
const TOUR_SHOTS = new Set(['console-history', 'workspace-viewer', 'command-palette', 'members']);

type Shot = {
  name: string;
  path: string;
  as?: 'ada' | 'alan';
  /** Interaction after load (open a dialog, press a shortcut). */
  act?: (page: Page) => Promise<void>;
  /** The screen intentionally triggers an HTTP error, so ignore resource-load console errors. */
  expectsHttpError?: boolean;
  fullPage?: boolean;
};

async function apiJson<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await fetch(BASE + path, { ...init, headers });
  if (!res.ok) throw new Error(`${path}: ${String(res.status)} ${await res.text()}`);
  return (await res.json()) as T;
}

async function apiLogin(username: string): Promise<string> {
  const { accessToken } = await apiJson<{ accessToken: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: username, password: PASSWORD }),
  });
  return accessToken;
}

type Theme = (typeof THEMES)[number];
type Preferences = { theme: Theme | 'system'; accent: string };

/**
 * The stored profile preference wins over local appearance at sign-in, so each pass sets the
 * demo users' stored theme and the originals are restored afterwards.
 */
class DemoPreferences {
  private readonly original = new Map<string, Preferences>();
  constructor(private readonly tokens: Record<string, string>) {}

  async apply(theme: Theme): Promise<void> {
    for (const [user, token] of Object.entries(this.tokens)) {
      if (!this.original.has(user)) {
        this.original.set(user, await apiJson<Preferences>('/api/me/preferences', { token }));
      }
      await this.patch(token, { theme, accent: 'blue' });
    }
  }

  async restore(): Promise<void> {
    for (const [user, prefs] of this.original) {
      const token = this.tokens[user];
      if (token) await this.patch(token, { theme: prefs.theme, accent: prefs.accent });
    }
  }

  private async patch(token: string, body: Preferences): Promise<void> {
    await apiJson('/api/me/preferences', { method: 'PATCH', token, body: JSON.stringify(body) });
  }
}

/** Ids and invite codes needed for the join and no-access screens. */
async function demoFixtures(
  accessToken: string,
): Promise<{ roomId: string; inviteCode: string; demoRoomId: string }> {
  const rooms = await apiJson<{ id: string; name: string }[]>('/api/rooms', { token: accessToken });
  const demo = rooms.find((r) => r.name === 'Demo: Binary search');
  if (!demo)
    throw new Error(
      'Seed room "Demo: Binary search" not found. Run npm run db:seed -w @synclab/server.',
    );
  const code = await ensureDemoRoom(accessToken, demo.id);
  // A time-limit case first (for the history figure), then the room's own program, so the
  // console in the workspace figures shows a real result.
  const tle = await runAndWait(
    accessToken,
    demo.id,
    'print("searching...")\nwhile True:\n    pass\n',
  );
  const ok = await runAndWait(accessToken, demo.id, code);
  console.log(`demo runs: ${tle.status}, ${ok.status}`);
  const room = rooms.find((r) => r.name === 'Hackathon: route planner');
  if (!room)
    throw new Error(
      'Seed room "Hackathon: route planner" not found. Run npm run db:seed -w @synclab/server.',
    );
  const detail = await apiJson<{ inviteCode: string | null }>(`/api/rooms/${room.id}`, {
    token: accessToken,
  });
  if (!detail.inviteCode) throw new Error('Demo room has no invite code');
  return { roomId: room.id, inviteCode: detail.inviteCode, demoRoomId: demo.id };
}

/**
 * Puts the demo room back to its seeded state through the real sync protocol, as a user would:
 * rooms seeded before the whiteboard existed get the sketch, seeded shapes that were moved or
 * deleted are restored (other drawings are left alone), and the shared language is reset to the
 * seeded Python if someone switched it.
 */
async function ensureDemoRoom(token: string, roomId: string): Promise<string> {
  const me = await apiJson<{ id: string }>('/api/me', { token });
  const { ticket } = await apiJson<{ ticket: string }>(`/api/rooms/${roomId}/ws-ticket`, {
    method: 'POST',
    token,
  });
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(`${BASE.replace(/^http/, 'ws')}/ws`, roomId, doc, {
    params: { ticket },
    WebSocketPolyfill: WebSocket as unknown as typeof globalThis.WebSocket,
    disableBc: true,
  });
  provider.on('connection-close', () => {
    provider.shouldConnect = false;
  });
  const start = Date.now();
  while (!provider.synced) {
    if (Date.now() - start > 10_000) throw new Error('could not sync the demo room');
    await new Promise((r) => setTimeout(r, 50));
  }
  if (doc.getMap('meta').get('language') !== 'python') {
    doc.getMap('meta').set('language', 'python');
    console.log('reset the demo room language to python');
  }
  const shapes = doc.getMap<Record<string, unknown>>('shapes');
  const zorder = doc.getArray<string>('zorder');
  const changed = binarySearchSketch(me.id).filter((seeded) => {
    const current = shapes.get(seeded.id);
    if (!current) return true;
    const { author: _a, ...want } = seeded;
    return Object.entries(want).some(([k, v]) => JSON.stringify(current[k]) !== JSON.stringify(v));
  });
  if (changed.length > 0) {
    doc.transact(() => {
      const ordered = new Set(zorder.toArray());
      for (const sh of changed) {
        shapes.set(sh.id, sh);
        if (!ordered.has(sh.id)) zorder.push([sh.id]);
      }
    });
    console.log(`restored ${String(changed.length)} seeded whiteboard shapes`);
  }
  await new Promise((r) => setTimeout(r, 800));
  const code = doc.getText('monaco').toJSON();
  provider.destroy();
  doc.destroy();
  return code;
}

/** Run code through the real API and sandbox, and wait for the result. */
async function runAndWait(
  token: string,
  roomId: string,
  source: string,
): Promise<{ status: string }> {
  const { jobId } = await apiJson<{ jobId: string }>(`/api/rooms/${roomId}/execute`, {
    method: 'POST',
    token,
    body: JSON.stringify({ language: 'python', source, stdin: '' }),
  });
  const start = Date.now();
  for (;;) {
    const run = await apiJson<{ status: string }>(`/api/executions/${jobId}`, { token });
    if (run.status !== 'queued' && run.status !== 'running') return run;
    if (Date.now() - start > 60_000) throw new Error('the demo run did not finish');
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function signIn(page: Page, username: string): Promise<void> {
  await page.goto(`${BASE}/login?local=1`);
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/rooms$/);
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
}

async function captureAll(
  browser: Browser,
  shots: Shot[],
  prefs: DemoPreferences,
): Promise<string[]> {
  const errors: string[] = [];
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
      await prefs.apply(theme);
      for (const user of [undefined, 'ada', 'alan'] as const) {
        const group = shots.filter((s) => s.as === user);
        if (group.length === 0) continue;
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          deviceScaleFactor: vp.name === 'phone' ? 2 : 1,
          colorScheme: theme,
          reducedMotion: 'reduce',
        });
        await context.addInitScript((t) => {
          localStorage.setItem('synclab:appearance', JSON.stringify({ theme: t, accent: 'blue' }));
        }, theme);
        const page = await context.newPage();
        let current: Shot | undefined;
        page.on('console', (m) => {
          if (m.type() !== 'error') return;
          if (current?.expectsHttpError && m.text().startsWith('Failed to load resource')) return;
          errors.push(`${current?.name ?? 'setup'} ${vp.name}/${theme}: ${m.text()}`);
        });
        page.on('pageerror', (e) =>
          errors.push(`${current?.name ?? 'setup'} ${vp.name}/${theme}: ${e.message}`),
        );
        if (user) await signIn(page, user);
        for (const shot of group) {
          current = shot;
          await page.goto(BASE + shot.path);
          await settle(page);
          if (shot.act) {
            await shot.act(page);
            await settle(page);
          }
          await page.screenshot({
            path: resolve(OUT, `${shot.name}-${vp.name}-${theme}.png`),
            fullPage: shot.fullPage ?? false,
          });
          if (shot.name === 'workspace' && vp.name === 'desktop') {
            await page.screenshot({ path: resolve(HERO, `app-${theme}.png`) });
          }
          // The landing page's product tour shows these screens (real captures, like the hero).
          if (TOUR_SHOTS.has(shot.name) && vp.name === 'desktop') {
            await page.screenshot({ path: resolve(HERO, `tour-${shot.name}-${theme}.png`) });
          }
          console.log(`captured ${shot.name} ${vp.name}/${theme}`);
        }
        await context.close();
      }
    }
  }
  return errors;
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(HERO, { recursive: true });
  const tokens = { ada: await apiLogin('ada'), alan: await apiLogin('alan') };
  const { roomId, inviteCode, demoRoomId } = await demoFixtures(tokens.ada);
  const prefs = new DemoPreferences(tokens);
  const shots: Shot[] = [
    { name: 'landing', path: '/', fullPage: true },
    { name: 'login', path: '/login' },
    { name: 'register', path: '/register' },
    { name: 'not-found', path: '/no-such-page' },
    { name: 'dashboard', path: '/rooms', as: 'ada' },
    {
      name: 'command-palette',
      path: '/rooms',
      as: 'ada',
      act: async (p) => {
        await p.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
        await p.getByRole('combobox').fill('graph');
      },
    },
    {
      name: 'create-room',
      path: '/rooms',
      as: 'ada',
      act: async (p) => {
        await p.getByRole('button', { name: 'New room' }).first().click();
      },
    },
    { name: 'settings', path: '/settings', as: 'ada' },
    { name: 'settings-account', path: '/settings?tab=account', as: 'ada', fullPage: true },
    { name: 'shortcuts', path: '/rooms', as: 'ada', act: (p) => p.keyboard.press('?') },
    { name: 'join', path: `/join/${inviteCode}`, as: 'alan' },
    { name: 'no-access', path: `/rooms/${roomId}`, as: 'alan', expectsHttpError: true },
    {
      name: 'workspace',
      path: `/rooms/${demoRoomId}`,
      as: 'ada',
      act: async (p) => {
        await p.waitForFunction(
          () =>
            (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').trim()
              .length > 0,
          undefined,
          { timeout: 30_000 },
        );
        await p.waitForTimeout(1200);
      },
    },
    {
      name: 'workspace-viewer',
      path: `/rooms/${demoRoomId}`,
      as: 'alan',
      act: async (p) => {
        await p.waitForFunction(
          () =>
            (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').trim()
              .length > 0,
          undefined,
          { timeout: 30_000 },
        );
        await p.waitForTimeout(1200);
      },
    },
    {
      name: 'console-history',
      path: `/rooms/${demoRoomId}`,
      as: 'ada',
      act: async (p) => {
        // On phones the console is one of the workspace tabs.
        if ((p.viewportSize()?.width ?? 1440) < 768) {
          await p.getByRole('radio', { name: 'Console' }).click();
        }
        await p.getByRole('combobox', { name: 'Run history' }).click();
        await p
          .getByRole('option', { name: /Time limit exceeded/ })
          .first()
          .click();
        await p.waitForTimeout(400);
      },
    },
    {
      name: 'members',
      path: `/rooms/${demoRoomId}`,
      as: 'ada',
      act: async (p) => {
        await p.waitForFunction(
          () =>
            (document.querySelector('.monaco-editor .view-lines')?.textContent ?? '').trim()
              .length > 0,
          undefined,
          { timeout: 30_000 },
        );
        await p.getByRole('button', { name: 'Members' }).click();
        await p.waitForTimeout(400);
      },
    },
  ];
  const browser = await chromium.launch();
  try {
    const errors = await captureAll(browser, shots, prefs).finally(() => prefs.restore());
    if (errors.length > 0) {
      console.error(`console errors:\n${errors.join('\n')}`);
      process.exit(1);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
