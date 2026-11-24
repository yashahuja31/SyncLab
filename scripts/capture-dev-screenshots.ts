/**
 * Design-review screenshots: every listed page at desktop (1440×900) and phone (390×844) sizes,
 * in light and dark. Start the web dev server first (`npm run dev -w @synclab/web`), then
 * `npm run screenshots:dev`. Output: docs/screenshots/<page>-<viewport>-<theme>.png
 */
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.SCREENSHOT_BASE_URL ?? 'http://localhost:3000';
const OUT = resolve(import.meta.dirname, '../docs/screenshots');
const PAGES = (process.env.SCREENSHOT_PAGES ?? 'components:/dev/components,home:/')
  .split(',')
  .map((p) => {
    const [name = '', path = '/'] = p.split(':');
    return { name, path };
  });
const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
];
const THEMES = ['light', 'dark'] as const;

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    for (const vp of VIEWPORTS) {
      for (const theme of THEMES) {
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
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(`${vp.name}/${theme}: ${m.text()}`);
        });
        page.on('pageerror', (e) => errors.push(`${vp.name}/${theme}: ${e.message}`));
        for (const p of PAGES) {
          await page.goto(BASE + p.path, { waitUntil: 'networkidle' });
          await page.evaluate(() => document.fonts.ready);
          const file = resolve(OUT, `${p.name}-${vp.name}-${theme}.png`);
          await page.screenshot({ path: file, fullPage: true });
          console.log(`captured ${file}`);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (errors.length > 0) {
    console.error(`console errors:\n${errors.join('\n')}`);
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
