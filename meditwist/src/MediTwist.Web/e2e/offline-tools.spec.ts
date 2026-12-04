import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

// Downloading a pack writes an export record, so this runs in rehearsal.
test.use({ storageState: statePath('rehearsal') });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'doctor');
});

test('calculators give the expected illustrative results', async ({ page }) => {
  await open(page, '/tools');
  await page.getByLabel(/Weight \(kg\)/).first().fill('70');
  await page.getByLabel(/Height \(m\)/).fill('1.75');
  await page.locator('#bmi').getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByTestId('result-bmi')).toContainText('22.9');

  await page.getByLabel(/Systolic/).fill('120');
  await page.getByLabel(/Diastolic/).fill('80');
  await page.locator('#map').getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByTestId('result-map')).toContainText('93.3');

  await page.locator('#bsa').getByLabel(/Height \(cm\)/).fill('170');
  await page.locator('#bsa').getByLabel(/Weight \(kg\)/).fill('70');
  await page.locator('#bsa').getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByTestId('result-bsa')).toContainText('1.82');

  await page.locator('#bmi').getByLabel(/Height \(m\)/).fill('-1');
  await page.locator('#bmi').getByRole('button', { name: 'Calculate' }).click();
  await expect(page.locator('#bmi').getByRole('alert')).toBeVisible();
  await expectAccessible(page, 'tools');
});

test('the offline pack is verified, stored and readable when the network drops', async ({ page, context }) => {
  await open(page, '/');
  await page.getByRole('button', { name: 'Download offline pack' }).click();
  await expect(page.getByTestId('offline-result')).toContainText('Verified and stored');

  await context.setOffline(true);
  await expect(page.getByText('You are offline').first()).toBeVisible();
  await page.locator('.app-footer').getByRole('link', { name: 'Offline' }).click();
  const list = page.locator('[data-tour="offline-list"]');
  await expect(list.getByRole('heading', { level: 2 }).first()).toBeVisible();
  await list.getByRole('button', { name: /Hypertension in adults/ }).first().click();
  await expect(list.locator('.offline-pathway .field-row').first()).toBeVisible();
  await expectAccessible(page, 'offline page');
  await context.setOffline(false);
});
