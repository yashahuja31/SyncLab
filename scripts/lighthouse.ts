/**
 * Lighthouse scores for the public pages of a running SyncLab (by default the Docker stack, which
 * serves the production build), on mobile (Lighthouse's default throttled phone) and desktop.
 *
 *   npm run lighthouse                          # http://localhost:8088
 *   LIGHTHOUSE_BASE_URL=https://synclab.example.com npm run lighthouse
 *
 * Uses Playwright's Chromium. Full reports go to test-results/lighthouse/, the scores to
 * bench/lighthouse.json. Pages behind sign-in are covered by the accessibility e2e suite instead.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.LIGHTHOUSE_BASE_URL ?? 'http://localhost:8088';
const ROOT = resolve(import.meta.dirname, '..');
const REPORTS = resolve(ROOT, 'test-results', 'lighthouse');
const OUT = resolve(ROOT, 'bench', 'lighthouse.json');
const PAGES = [
  { name: 'landing', path: '/' },
  { name: 'sign-in', path: '/login' },
];
const FORM_FACTORS = ['mobile', 'desktop'] as const;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'] as const;

type Report = {
  categories: Record<string, { score: number | null }>;
  audits: Record<string, { numericValue?: number }>;
};

mkdirSync(REPORTS, { recursive: true });
const results: Record<string, unknown>[] = [];
for (const page of PAGES) {
  for (const formFactor of FORM_FACTORS) {
    const file = resolve(REPORTS, `${page.name}-${formFactor}.json`);
    const run = spawnSync(
      'npx',
      [
        '--yes',
        'lighthouse@12.6.1',
        BASE + page.path,
        '--quiet',
        '--output=json',
        `--output-path=${file}`,
        `--only-categories=${CATEGORIES.join(',')}`,
        '--chrome-flags=--headless=new',
        ...(formFactor === 'desktop' ? ['--preset=desktop'] : []),
      ],
      {
        cwd: ROOT,
        stdio: 'inherit',
        shell: process.platform === 'win32',
        env: { ...process.env, CHROME_PATH: chromium.executablePath() },
      },
    );
    if (run.status !== 0) {
      console.error(`lighthouse failed for ${page.path} (${formFactor})`);
      process.exit(run.status ?? 1);
    }
    const report = JSON.parse(readFileSync(file, 'utf8')) as Report;
    const scores = Object.fromEntries(
      CATEGORIES.map((c) => [c, Math.round((report.categories[c]?.score ?? 0) * 100)]),
    );
    const ms = (id: string) => Math.round(report.audits[id]?.numericValue ?? Number.NaN);
    const row = {
      page: page.path,
      formFactor,
      ...scores,
      firstContentfulPaintMs: ms('first-contentful-paint'),
      largestContentfulPaintMs: ms('largest-contentful-paint'),
      totalBlockingTimeMs: ms('total-blocking-time'),
      cumulativeLayoutShift:
        Math.round((report.audits['cumulative-layout-shift']?.numericValue ?? 0) * 1000) / 1000,
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }
}
mkdirSync(resolve(OUT, '..'), { recursive: true });
writeFileSync(
  OUT,
  `${JSON.stringify({ date: new Date().toISOString(), target: BASE, lighthouse: '12.6.1', results }, null, 2)}\n`,
);
console.log(`written to ${OUT}`);
