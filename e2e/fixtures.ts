import { randomBytes } from 'node:crypto';
import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

/**
 * A person using SyncLab: their own browser context (cookies) and page, plus an access token for
 * setting up state through the API. Each person signs up once per worker and is deleted, with the
 * rooms they own, when the worker ends.
 */
export type Person = {
  username: string;
  displayName: string;
  password: string;
  id: string;
  context: BrowserContext;
  page: Page;
  /** Call the API as this person. Throws with the response body on a non-2xx answer. */
  api: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;
};

const PASSWORD = `e2e-${randomBytes(9).toString('base64url')}`;
const RUN = randomBytes(3).toString('hex');

async function signUp(browser: Browser, role: string, displayName: string): Promise<Person> {
  const context = await browser.newContext();
  const username = `e2e${role}${RUN}`;
  const res = await context.request.post('/api/auth/register', {
    data: { username, email: `${username}@example.test`, password: PASSWORD, displayName },
  });
  if (!res.ok()) throw new Error(`sign-up failed: ${String(res.status())} ${await res.text()}`);
  const body = (await res.json()) as { accessToken: string; user: { id: string } };
  let token = body.accessToken;

  // The refresh and CSRF cookies from sign-up are in the context's cookie jar, so the page signs in
  // by itself; the API helper renews its own token the same way when it expires.
  const refresh = async () => {
    const csrf = (await context.cookies()).find((c) => c.name === 'synclab_csrf')?.value ?? '';
    const r = await context.request.post('/api/auth/refresh', {
      headers: { 'x-csrf-token': csrf },
    });
    if (!r.ok()) throw new Error(`refresh failed: ${String(r.status())}`);
    token = ((await r.json()) as { accessToken: string }).accessToken;
  };
  const api = async <T>(method: string, path: string, data?: unknown): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const r = await context.request.fetch(path, {
        method,
        headers: { authorization: `Bearer ${token}` },
        ...(data === undefined ? {} : { data }),
      });
      if (r.status() === 401 && attempt === 0) {
        await refresh();
        continue;
      }
      if (!r.ok()) throw new Error(`${method} ${path}: ${String(r.status())} ${await r.text()}`);
      return (r.status() === 204 ? undefined : await r.json()) as T;
    }
  };
  const page = await context.newPage();
  return { username, displayName, password: PASSWORD, id: body.user.id, context, page, api };
}

async function remove(person: Person): Promise<void> {
  await person.page.close();
  await person
    .api('DELETE', '/api/me', { password: person.password, ownedRooms: 'delete' })
    .catch((err: unknown) => {
      console.warn(`could not delete ${person.username}:`, err);
    });
  await person.context.close();
}

export const test = base.extend<object, { owner: Person; guest: Person }>({
  owner: [
    async ({ browser }, use) => {
      const person = await signUp(browser, 'own', 'Ada E2E');
      await use(person);
      await remove(person);
    },
    { scope: 'worker' },
  ],
  guest: [
    async ({ browser }, use) => {
      const person = await signUp(browser, 'gst', 'Grace E2E');
      await use(person);
      await remove(person);
    },
    { scope: 'worker' },
  ],
});

export { expect };

export type Room = { id: string; name: string; inviteCode: string | null };

/** Create a room through the API (the UI flow has its own test). */
export function createRoom(owner: Person, name: string, language = 'python'): Promise<Room> {
  return owner.api<Room>('POST', '/api/rooms', { name, language });
}

/** Open a room and wait until its code has synced into the editor. */
export async function openRoom(page: Page, roomId: string): Promise<void> {
  await page.goto(`/rooms/${roomId}`);
  await expect(page.getByTestId('code-editor')).toBeVisible();
  await expect(page.locator('.monaco-editor .view-lines')).not.toBeEmpty();
}

/** The text Monaco shows (visible lines; the test files are short). */
export function editorText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const lines = [...document.querySelectorAll('.monaco-editor .view-line')] as HTMLElement[];
    return (
      lines
        .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
        // Monaco renders spaces as no-break spaces (U+00A0).
        .map((l) => l.textContent.replace(/\u00a0/g, ' '))
        .join('\n')
    );
  });
}

/**
 * Replace the open file's text as a user would (select all, type). `insertText` is used so the
 * editor's auto-indent and bracket closing do not change what is typed.
 */
export async function replaceCode(page: Page, code: string): Promise<void> {
  await page.locator('.monaco-editor .view-lines').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(code);
}

/** Wait until `fn` returns true, polling, so remote edits have time to arrive. */
export async function eventually(fn: () => Promise<boolean>, timeout = 15_000): Promise<void> {
  await expect.poll(fn, { timeout }).toBe(true);
}
