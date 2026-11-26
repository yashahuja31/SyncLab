import { expect, test } from './fixtures.js';

/**
 * Visual snapshots of the signed-out screens, which have no live data. Baselines are made by
 * running the suite (`npm run test:e2e -- --update-snapshots`) and are per platform, because font
 * rendering differs between operating systems.
 */
for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    for (const [name, path] of [
      ['login', '/login'],
      ['register', '/register'],
      ['not-found', '/no-such-page'],
    ] as const) {
      test(`${name} looks as approved (${theme})`, async ({ browser }) => {
        const context = await browser.newContext({
          colorScheme: theme,
          viewport: { width: 1280, height: 800 },
          reducedMotion: 'reduce',
        });
        await context.addInitScript((t) => {
          localStorage.setItem('synclab:appearance', JSON.stringify({ theme: t, accent: 'blue' }));
        }, theme);
        const page = await context.newPage();
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(`${name}-${theme}.png`);
        await context.close();
      });
    }
  });
}
