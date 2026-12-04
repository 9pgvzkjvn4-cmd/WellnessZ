import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

test.use({ storageState: statePath('rehearsal') });

test('insights charts are labelled as sample data; the audit trail exports CSV', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'superadmin');
  await open(page, '/insights');
  const charts = page.locator('[data-tour="insights-charts"] figure.chart');
  await expect(charts.first()).toBeVisible();
  expect(await charts.count()).toBeGreaterThanOrEqual(4);
  for (const title of ['Most searched', 'Searches with no answer']) {
    const chart = charts.filter({ hasText: title });
    await expect(chart).toContainText('Sample data');
    expect(await chart.locator('rect.chart-bar').count()).toBeGreaterThan(0);
  }
  await expectAccessible(page, 'insights');

  await open(page, '/audit');
  await expect(page.getByText('An append-only ledger')).toBeVisible();
  const rows = page.locator('[data-tour="audit-table"] tbody tr');
  await expect(rows.first()).toBeVisible();
  await page.getByLabel('Action starts with').fill('change.');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(rows.first().locator('code')).toContainText('change.');
  await expectAccessible(page, 'audit');

  const csv = await page.request.get('/api/audit.csv?action=change.');
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect((await csv.text()).split('\n')[0].toLowerCase()).toContain('action');

  // Audit is for the superadmin only.
  await switchPersona(page, 'lead');
  expect((await page.request.get('/api/audit')).status()).toBe(403);
});
