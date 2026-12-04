import { expect, test } from '@playwright/test';
import { open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

// Scene 6 in the rehearsal workspace: install the newer cardiology pack, then propose a three-way merge.
test.use({ storageState: statePath('rehearsal') });

test('a guideline update is proposed as a merge with conflicts for approvers (rehearsal)', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'superadmin');
  await open(page, '/setup?step=packs');
  const upgrade = page.getByRole('button', { name: 'Upgrade to 1.1.0' });
  if (await upgrade.count()) {
    await upgrade.click();
    await expect(page.getByText(/CARDIOLOGY 1\.1\.0 verified and installed/)).toBeVisible();
  }
  const row = page.locator('tbody tr').filter({ has: page.locator('td:nth-child(2)', { hasText: /^1\.1\.0$/ }) });
  await expect(row).toContainText('Installed');

  await switchPersona(page, 'lead');
  await open(page, '/updates');
  const card = page.locator('.change-card', { hasText: 'HTN-ADULT' });
  await expect(card).toBeVisible();
  const propose = card.getByRole('button', { name: 'Propose merge' });
  if (await propose.count()) {
    await propose.click();
    await page.getByRole('button', { name: 'Review the proposal' }).click();
  } else {
    await card.getByRole('link', { name: 'Open the proposed merge' }).click();
  }
  await expect(page).toHaveURL(/\/approvals\//);
  await expect(page.locator('.page-header')).toContainText('Merge');
  await expect(page.getByTestId('conflicts')).toBeVisible();
  expect(await page.getByTestId('conflicts').locator('tbody tr').count()).toBeGreaterThan(0);
});
