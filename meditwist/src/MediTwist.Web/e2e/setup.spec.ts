import { expect, test } from '@playwright/test';
import { expectAccessible, open } from './support/helpers';
import { statePath } from './support/workspaces';

// lakeshore is the fresh-setup workspace. This spec only reads and previews: nothing is saved or published.
test.use({ storageState: statePath('lakeshore') });

test('the setup wizard renders in lakeshore with the formulary diff preview', async ({ page }) => {
  await open(page, '/setup');
  await expect(page.getByRole('heading', { name: 'Setup wizard' })).toBeVisible();
  const steps = page.locator('[data-tour="setup-steps"] button.step');
  await expect(steps).toHaveCount(8);
  await expect(steps.nth(0)).toHaveClass(/is-done/);
  await expect(steps.nth(1)).toHaveClass(/is-done/);
  await expect(page.locator('[data-tour="setup-steps"]')).toContainText('Draft');

  const checks = page.locator('[data-tour="setup-checks"] .checks li');
  await expect(checks).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Publish: go live' })).toBeDisabled();
  await expectAccessible(page, 'setup wizard');

  await steps.filter({ hasText: 'Choose specialties and languages' }).click();
  await expect(page).toHaveURL(/step=/);
  await expect(page.getByLabel('Cardiology')).toBeVisible();

  await steps.filter({ hasText: 'Add local overlays' }).click();
  await page.getByRole('button', { name: 'Use the sample file' }).click();
  const diff = page.getByTestId('formulary-diff');
  await expect(diff).toContainText('formulary-sample.csv');
  await expect(diff).toContainText('added');
  await page.getByRole('button', { name: 'Use an edited copy' }).click();
  await expect(diff).toContainText('formulary-sample-edited.csv');
  await expectAccessible(page, 'setup overlays with diff');

  await steps.filter({ hasText: 'Install knowledge packs' }).click();
  await expect(page.getByRole('rowheader', { name: /CARDIOLOGY/ }).first()).toBeVisible();
});
