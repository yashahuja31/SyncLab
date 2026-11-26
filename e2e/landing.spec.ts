import { expect, test } from './fixtures.js';

/** The landing page's interactive sections, in a real browser and signed out. */
test.describe('landing page', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('keeps its original content and reveals the new sections as they scroll in', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Code, sketch and run together.' }),
    ).toBeVisible();
    for (const heading of [
      'How it works',
      'Start in any of ten languages',
      'A closer look',
      'Safe by design',
      'Try the whiteboard',
      'Measured, not promised',
      'Questions',
      'Bring your group into one room',
    ]) {
      const h = page.getByRole('heading', { name: heading, level: 2 });
      await h.scrollIntoViewIfNeeded();
      await expect(h).toBeVisible();
    }
    await expect(page.locator('.reveal:not([data-visible="true"])')).toHaveCount(0);
  });

  test('shows each language’s starter program and what it prints', async ({ page }) => {
    await page.goto('/');
    const section = page.getByRole('region', { name: 'Start in any of ten languages' });
    await section.scrollIntoViewIfNeeded();
    await section.getByRole('tab', { name: 'Rust' }).click();
    await expect(section.getByText('main.rs')).toBeVisible();
    await expect(section.getByText('Compiled in its own container, then run')).toBeVisible();
    await expect(section.locator('pre')).toContainText('fn main()');
    await section.getByLabel('Input').fill('Grace');
    await expect(section.getByRole('status')).toHaveText('Hello, Grace!');
    await section.getByRole('tab', { name: 'Rust' }).press('ArrowRight');
    await expect(section.getByRole('tab', { name: 'PHP' })).toBeFocused();
    await expect(section.getByText('main.php')).toBeVisible();
  });

  test('tours real screens, draws on the sketchpad and opens answers', async ({ page }) => {
    await page.goto('/');
    const tour = page.getByRole('region', { name: 'A closer look' });
    await tour.scrollIntoViewIfNeeded();
    await tour.getByRole('tab', { name: 'Command palette' }).click();
    const shot = tour.getByAltText(/command palette open/);
    await expect(shot).toBeVisible();
    await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1440);

    const sketch = page.getByRole('region', { name: 'Try the whiteboard' });
    await sketch.scrollIntoViewIfNeeded();
    const board = sketch.getByRole('img', { name: /Sketch board/ });
    const box = await board.boundingBox();
    if (!box) throw new Error('no sketch board');
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 140, { steps: 6 });
    await page.mouse.up();
    await expect(sketch.getByText('1 shape')).toBeVisible();
    await expect(board.locator('rect')).toHaveCount(1);

    const faq = page.getByRole('region', { name: 'Questions' });
    await faq.scrollIntoViewIfNeeded();
    await faq.getByText('What does it cost?').click();
    await expect(faq.getByText(/open source under the MIT license/)).toBeVisible();
  });
});
