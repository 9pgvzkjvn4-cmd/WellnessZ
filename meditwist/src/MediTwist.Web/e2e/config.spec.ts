import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

// Preview only: the configuration is never saved here.
test.use({ storageState: statePath('harbourview') });

test('configuration explorer shows seven layers, a lock and a refused preview', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'superadmin');
  await open(page, '/config?key=voice.speed');
  const layers = page.getByTestId('layer-stack').locator('li');
  await expect(layers).toHaveCount(7);
  await expect(layers.filter({ hasText: 'Organisation' })).toContainText('Locked here');
  await expect(page.getByTestId('resolved-value')).toBeVisible();

  await page.locator('#try-layer').selectOption('Department');
  await page.locator('#try-value').fill('1.5');
  await page.getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByTestId('config-preview');
  await expect(preview).toContainText('This change would be refused');
  await expect(preview).toContainText('locked at the Organisation layer');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expectAccessible(page, 'configuration explorer');

  // An accepted preview shows the impact across departments.
  await page.locator('.key-item', { hasText: 'escalation.onCallPhone' }).click();
  await page.locator('#try-layer').selectOption('Site');
  await page.locator('#try-value').fill('+00 1234 9999');
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByTestId('config-preview')).toContainText('This change would be accepted');
  await expect(page.getByTestId('config-preview')).toContainText(/departments on \d+ site/);
});
