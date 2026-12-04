import { expect, test } from '@playwright/test';
import { expectAccessible, open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

const HTN = '7a2e9c40-0000-4000-8000-000000002001';

// Changes data, so it runs in the rehearsal workspace. Nothing is published.
test.use({ storageState: statePath('rehearsal') });

test('lead writes a stricter change, cannot approve it, approver1 approves (rehearsal)', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'lead');
  await open(page, `/builder/${HTN}`);

  const review = page.getByLabel(/Review interval after starting treatment/);
  const before = Number(await review.inputValue());
  expect(before).toBeGreaterThan(1);
  await review.fill(String(before - 1));
  const classification = page.getByTestId('classification');
  await expect(classification).toContainText('Stricter');
  await expectAccessible(page, 'pathway builder');

  const title = `E2E shorter review interval ${new Date().toISOString().slice(0, 16)}`;
  await page.getByLabel('Change title').fill(title);
  await page.getByRole('button', { name: 'Create and submit for approval' }).click();
  await expect(page).toHaveURL(/\/approvals\/[0-9a-f-]{36}$/);
  const url = page.url();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.locator('.page-header')).toContainText('Submitted');
  await expect(page.locator('.page-header')).toContainText('0 of 2 approvals');

  // The author tries to approve: the server refuses and the screen says why.
  await page.getByTestId('decide').getByRole('button', { name: 'Approve' }).click();
  const refusal = page.getByTestId('refusal');
  await expect(refusal).toContainText('Refused by the server');
  await expect(refusal).toContainText('HTTP 403');
  await expect(refusal).toContainText(/change\.(notApprover|selfApproval)/);
  await expectAccessible(page, 'approval refusal');

  // Another persona, a clinical approver, approves.
  await switchPersona(page, 'approver1');
  await page.goto(url);
  await page.getByLabel(/Comment/).fill('Reviewed in the end-to-end test.');
  await page.getByTestId('decide').getByRole('button', { name: 'Approve' }).click();
  await expect(page.locator('.decision-list')).toContainText('Approved by');
  await expect(page.locator('.page-header')).toContainText('1 of 2 approvals');

  // Deciding twice is refused too.
  await page.getByTestId('decide').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByTestId('refusal')).toContainText('change.alreadyDecided');
});
