import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createRoom, expect, openRoom, test } from './fixtures.js';

/**
 * axe-core (WCAG 2.0/2.1 A and AA rules) on every main screen, in light and dark. The suite fails
 * on serious and critical violations; minor and moderate ones are printed so they stay visible.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function audit(page: Page, label: string): Promise<void> {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const blocking = result.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  for (const v of result.violations.filter((x) => !blocking.includes(x))) {
    console.log(`[${label}] ${v.impact ?? 'unknown'}: ${v.id} (${String(v.nodes.length)})`);
  }
  expect(
    blocking.map((v) => ({
      rule: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => ({
        target: n.target.join(' '),
        html: n.html.slice(0, 160),
        why: n.failureSummary?.split('\n').slice(1).join(' ').slice(0, 220),
      })),
    })),
    `${label}: serious or critical accessibility violations`,
  ).toEqual([]);
}

/** Scroll to the bottom in steps so every scroll-revealed section appears, then wait for it. */
async function revealAll(page: Page): Promise<void> {
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400);
  await expect(page.locator('.reveal:not([data-visible="true"])')).toHaveCount(0);
  await page.waitForTimeout(500); // the reveal transition
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test(`signed-out pages have no serious accessibility issues (${theme})`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ colorScheme: theme });
      await context.addInitScript((t) => {
        localStorage.setItem('synclab:appearance', JSON.stringify({ theme: t, accent: 'blue' }));
      }, theme);
      const page = await context.newPage();
      for (const path of ['/', '/login', '/register', '/no-such-page']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        if (path === '/') {
          // Landing sections fade in as they scroll into view, and axe skips invisible content:
          // reveal everything and open an answer first.
          await revealAll(page);
          await page.getByText('Where is our code kept?').click();
        }
        await audit(page, `${path} ${theme}`);
      }
      await context.close();
    });

    test(`signed-in screens have no serious accessibility issues (${theme})`, async ({ owner }) => {
      const { page } = owner;
      await owner.api('PATCH', '/api/me/preferences', { theme });
      const room = await createRoom(owner, `E2E a11y ${theme}`);
      await page.goto('/rooms');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await audit(page, `/rooms ${theme}`);
      await page.goto('/settings');
      await audit(page, `/settings ${theme}`);
      await openRoom(page, room.id);
      await expect(page.getByTestId('whiteboard')).toBeVisible();
      await audit(page, `room ${theme}`);
      await owner.api('DELETE', `/api/rooms/${room.id}`);
    });
  });
}
