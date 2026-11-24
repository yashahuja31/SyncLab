/**
 * Renders the favicon PNGs, app icons and the Open Graph image from apps/web/public/favicon.svg
 * with headless Chromium. Run: npm run icons
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC = resolve(ROOT, 'apps/web/public');
const svg = readFileSync(resolve(PUBLIC, 'favicon.svg'), 'utf8');
const inter = `data:font/woff2;base64,${readFileSync(
  resolve(ROOT, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
).toString('base64')}`;

const ICONS: { file: string; size: number }[] = [
  { file: 'favicon-32.png', size: 32 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
];

const og = `<!doctype html><html><head><style>
@font-face { font-family: Inter; src: url('${inter}') format('woff2'); font-weight: 100 900; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; background: #F5F5F7; font-family: Inter, sans-serif; color: #1D1D1F;
  -webkit-font-smoothing: antialiased; display: flex; flex-direction: column; justify-content: space-between; padding: 72px 80px; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 30px; font-weight: 600; letter-spacing: -0.012em; }
.brand svg { width: 56px; height: 56px; }
h1 { font-size: 76px; line-height: 1.04; font-weight: 600; letter-spacing: -0.03em; max-width: 900px; }
p { font-size: 28px; line-height: 1.35; color: #6E6E73; max-width: 820px; margin-top: 24px; }
.rule { height: 1px; background: rgba(0,0,0,0.08); }
.foot { display: flex; gap: 32px; font-size: 22px; color: #6E6E73; padding-top: 24px; }
</style></head><body>
<div class="brand">${svg}<span>SyncLab</span></div>
<div><h1>Code, sketch and run together.</h1>
<p>A self-hosted room for editing code in real time, drawing on a shared whiteboard and running programs in a sandbox.</p></div>
<div><div class="rule"></div><div class="foot"><span>C++ · Python · JavaScript</span><span>Real-time CRDT sync</span><span>Isolated containers</span></div></div>
</body></html>`;

async function main(): Promise<void> {
  const browser = await chromium.launch();
  try {
    for (const icon of ICONS) {
      const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
      await page.setContent(
        `<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${String(icon.size)}" height="${String(icon.size)}" `)}</body></html>`,
      );
      await page.screenshot({ path: resolve(PUBLIC, icon.file), omitBackground: true });
      await page.close();
      console.log(`wrote ${icon.file}`);
    }
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    await page.setContent(og);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: resolve(PUBLIC, 'og-image.png') });
    console.log('wrote og-image.png');
  } finally {
    await browser.close();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
