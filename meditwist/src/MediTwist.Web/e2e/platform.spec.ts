import { expect, test } from '@playwright/test';
import { expectAccessible, open } from './support/helpers';
import { statePath } from './support/workspaces';

// Read-only: lists workspaces. Never resets, rotates or disables anything.
test.use({ storageState: statePath('platform') });

test('the vendor console lists the workspaces and the tour feedback', async ({ page }) => {
  await open(page, '/platform');
  await expect(page.getByRole('heading', { name: 'Workspace console' })).toBeVisible();
  const table = page.getByTestId('workspaces');
  for (const ws of ['harbourview', 'saffron', 'desertrose', 'eastgate', 'lakeshore', 'rehearsal']) {
    await expect(table.locator('tbody th code', { hasText: new RegExp(`^${ws}$`) })).toBeVisible();
  }
  await expect(page.locator('.nav-desktop [data-nav]')).toHaveText(['Workspaces']);
  await expect(page.getByRole('heading', { name: 'Feedback from guided tours' })).toBeVisible();
  await expect(page.getByTestId('issued-code')).toHaveCount(0);
  await expectAccessible(page, 'workspace console');

  // Other screens are not available to the platform administrator.
  await page.goto('/search');
  await expect(page).toHaveURL(/\/platform$/);
  expect((await page.request.get('/api/pathways')).status()).toBe(403);
});
