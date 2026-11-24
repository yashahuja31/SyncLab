/**
 * Figure-ready screenshots of the running app, signed in as the seeded demo users.
 *
 *   1. Start the stack: `npm run dev` (or the dev server + API), with the demo seed loaded.
 *   2. `npm run screenshots` (SCREENSHOT_BASE_URL defaults to http://localhost:3000).
 *
 * Writes docs/screenshots/<screen>-<desktop|phone>-<light|dark>.png, and the landing page hero
 * images apps/web/public/screenshots/app-<light|dark>.png. Fails if any page logs a console error
 * (except where a screen deliberately shows an error response, e.g. "no access").
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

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
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await fetch(BASE + path, { ...init, headers });
  if (!res.ok) throw new Error(`${path}: ${String(res.status)} ${await res.text()}`);
  return (await res.json()) as T;
}

/** Ids and invite codes needed for the join and no-access screens. */
async function demoFixtures(): Promise<{ roomId: string; inviteCode: string }> {
  const { accessToken } = await apiJson<{ accessToken: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'ada', password: PASSWORD }),
  });
  const rooms = await apiJson<{ id: string; name: string }[]>('/api/rooms', { token: accessToken });
  const room = rooms.find((r) => r.name === 'Hackathon: route planner');
  if (!room)
    throw new Error(
      'Seed room "Hackathon: route planner" not found. Run npm run db:seed -w @synclab/server.',
    );
  const detail = await apiJson<{ inviteCode: string | null }>(`/api/rooms/${room.id}`, {
    token: accessToken,
  });
  if (!detail.inviteCode) throw new Error('Demo room has no invite code');
  return { roomId: room.id, inviteCode: detail.inviteCode };
}

async function signIn(page: Page, username: string): Promise<void> {
  await page.goto(`${BASE}/login`);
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

async function captureAll(browser: Browser, shots: Shot[]): Promise<string[]> {
  const errors: string[] = [];
  for (const vp of VIEWPORTS) {
    for (const theme of THEMES) {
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
          if (shot.name === 'dashboard' && vp.name === 'desktop') {
            await page.screenshot({ path: resolve(HERO, `app-${theme}.png`) });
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
  const { roomId, inviteCode } = await demoFixtures();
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
  ];
  const browser = await chromium.launch();
  try {
    const errors = await captureAll(browser, shots);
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
