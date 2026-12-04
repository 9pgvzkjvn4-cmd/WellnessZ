import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

test.use({ storageState: statePath('desertrose') });

test('desertrose opens in Arabic, right to left, and switches to English and back', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'doctor');
  await open(page, '/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(html).toHaveAttribute('lang', 'ar');
  await expect(page.locator('.nav-desktop [data-nav="home"]')).toHaveText('الرئيسية');
  // The navigation sits on the right in a right-to-left layout.
  const nav = await page.locator('.app-nav').boundingBox();
  const main = await page.locator('main').boundingBox();
  expect(nav!.x).toBeGreaterThan(main!.x);
  await expectAccessible(page, 'home in Arabic');

  // Only the workspace's languages are offered (en and ar).
  const switcher = page.locator('[data-tour="lang-switch"] button');
  await expect(switcher).toHaveText(['English', 'العربية']);
  await switcher.filter({ hasText: 'English' }).click();
  await expect(html).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('.nav-desktop [data-nav="home"]')).toHaveText('Home');
  await switcher.filter({ hasText: 'العربية' }).click();
  await expect(html).toHaveAttribute('dir', 'rtl');

  await open(page, `/search?q=${encodeURIComponent('ارتفاع ضغط الدم')}`);
  const results = page.locator('.results > li');
  await expect(results.first()).toBeVisible();
  await expect(results.first().locator('article')).toHaveAttribute('lang', 'ar');
  await expect(page.getByText('ترجمة آلية').first()).toBeVisible();
  await expectAccessible(page, 'search in Arabic');
});
