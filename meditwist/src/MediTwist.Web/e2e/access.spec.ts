import { expect, test } from '@playwright/test';
import { takeEnterSlot } from './support/budget';
import { accessCode } from './support/codes';
import { expectAccessible } from './support/helpers';

// A fresh browser with no session: the access page, a refused code, entry, persona choice, switch, leave.
test.describe('Entering the sandbox (harbourview)', () => {
  test('notice, refused code, entry, persona choice, switch and leave', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('MediTwist demo sandbox');
    await expect(page.getByTestId('sandbox-banner')).toBeVisible();
    await expectAccessible(page, 'access page');

    const enter = page.getByRole('button', { name: 'Enter the sandbox' });
    const code = page.locator('#code');
    await expect(code).toHaveAttribute('type', 'password');
    await expect(enter).toBeDisabled();

    // A wrong code is refused with a message that does not say why (no enumeration).
    await page.locator('#notice').check();
    await code.fill('not-a-real-code-0000');
    await takeEnterSlot();
    await enter.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Choose who you are in this demo' })).toHaveCount(0);

    // The real code, read at run time; the field is cleared once accepted.
    await code.fill(accessCode('harbourview'));
    await takeEnterSlot();
    await enter.click();
    await expect(page.getByRole('heading', { name: 'Choose who you are in this demo' })).toBeVisible();
    await expect(code).toHaveCount(0); // the code form is gone once the code is accepted
    const personas = page.locator('button[data-persona]');
    expect(await personas.count()).toBeGreaterThanOrEqual(9);
    await expectAccessible(page, 'persona chooser');

    await page.locator('button[data-persona="doctor"]').click();
    await expect(page.getByTestId('persona-switcher')).toContainText('Dr Noor Petrov');
    const nav = page.locator('.nav-desktop');
    await expect(nav.locator('[data-nav]')).toHaveText(['Home', 'Search', 'Pathways', 'Tools']);
    await expect(page.locator('[data-tour="home-tiles"]')).toBeVisible();
    await expectAccessible(page, 'department home (doctor)');

    // Switch to the department lead: role-based navigation grows.
    await page.getByTestId('persona-switcher').click();
    await page.locator('.menu button[data-persona="lead"]').click();
    await expect(page.getByTestId('persona-switcher')).toContainText('Dr Lee Okafor');
    await expect(nav.locator('[data-nav]')).toHaveText(['Home', 'Search', 'Pathways', 'Tools', 'Builder', 'Updates', 'Approvals', 'Insights']);

    // Leave ends the session.
    await page.getByRole('button', { name: 'Leave' }).click();
    await expect(page.getByRole('button', { name: 'Enter the sandbox' })).toBeVisible();
    const after = await page.request.get('/sandbox/context');
    expect(after.status()).toBe(401);
  });
});
