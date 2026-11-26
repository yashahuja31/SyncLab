import { expect, test } from './fixtures.js';

test('the theme follows the toggle and is kept for the next visit', async ({ owner }) => {
  const { page } = owner;
  await page.goto('/settings');
  await expect(page).toHaveTitle('Settings · SyncLab');
  const theme = page.getByRole('radiogroup', { name: 'Theme' });
  await theme.getByRole('radio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // The choice is saved to the profile, so a reload (or another device) keeps it.
  await expect
    .poll(async () => (await owner.api<{ theme: string }>('GET', '/api/me/preferences')).theme)
    .toBe('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await theme.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('signed-out visitors see the landing page and can reach sign-in', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/');
  await expect(page).toHaveTitle('SyncLab: code, sketch and run together');
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page).toHaveTitle('Sign in · SyncLab');
  await context.close();
});
