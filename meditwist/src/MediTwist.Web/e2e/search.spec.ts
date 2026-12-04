import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

test.use({ storageState: statePath('harbourview') });

test.describe('Search as the doctor (harbourview)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'doctor');
  });

  test('finds illustrative cards with grade, strength and source, and opens one', async ({ page }) => {
    await open(page, '/search');
    await page.getByLabel('Search evidence cards').fill('sepsis');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page).toHaveURL(/q=sepsis/);
    const results = page.locator('.results > li');
    await expect(results.first()).toBeVisible();
    expect(await results.count()).toBeGreaterThan(0);

    const first = results.first();
    await expect(first.getByRole('heading')).toContainText('(illustrative)');
    await expect(first.locator('.card-meta')).toContainText('Grade');
    await expect(first.locator('.card-meta')).toContainText(/Strong|Conditional|Weak/);
    await expect(first.locator('.card-meta')).toContainText('Source:');
    await expectAccessible(page, 'search results');

    const title = (await first.getByRole('heading').textContent())!.trim();
    await first.getByRole('link').click();
    await expect(page).toHaveURL(/\/cards\//);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByRole('heading', { name: 'In plain language' })).toBeVisible();
    await expectAccessible(page, 'card detail');
  });

  test('a phrase with no answer shows the content-gap message', async ({ page }) => {
    await open(page, '/search?q=jet%20lag');
    await expect(page.getByText('No cards match. This search is logged as a content gap.')).toBeVisible();
  });

  test('the screens run under the strict content security policy without violations', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', m => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', e => console.error(`Content Security Policy violation: ${e.violatedDirective} ${e.blockedURI}`));
    });
    const res = await page.goto('/');
    expect(res!.headers()['content-security-policy']).toContain("script-src 'self'");
    for (const path of ['/', '/search?q=sepsis', '/pathways/7a2e9c40-0000-4000-8000-000000002001', '/tools', '/demo', '/offline']) await open(page, path);
    expect(violations).toEqual([]);
  });
});

