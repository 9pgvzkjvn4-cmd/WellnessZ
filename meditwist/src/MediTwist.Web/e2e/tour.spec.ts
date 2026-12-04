import { expect, test } from '@playwright/test';
import { open, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';
import superadmin from '../src/tour/superadmin.json' with { type: 'json' };

// Runs the whole superadmin tour (brief S9) in rehearsal, where the feedback it sends may be stored.
test.use({ storageState: statePath('rehearsal') });

test('the superadmin tour runs end to end with feedback', async ({ page }) => {
  await page.goto('/');
  await switchPersona(page, 'superadmin');
  await open(page, '/demo');
  await page.getByRole('button', { name: 'Start the tour' }).click();
  const tour = page.getByTestId('tour');
  const steps = superadmin.steps;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    await expect(tour.getByRole('heading')).toHaveText(step.title);
    await expect(tour).toContainText(`Step ${i + 1} of ${steps.length}`);
    await expect(page).toHaveURL(new RegExp(`${step.route}(\\?|$)`));
    await expect(page.locator(`[data-tour="${step.target}"]`)).toHaveClass(/tour-target/);
    if (i === 0) {
      await tour.getByRole('button', { name: 'Thumbs up' }).click();
      await tour.getByRole('button', { name: 'Send feedback' }).click();
      await expect(tour).toContainText('Thank you for the feedback.');
    }
    if (i < steps.length - 1) await tour.getByRole('button', { name: 'Next' }).click();
  }
  await tour.getByRole('button', { name: 'End tour' }).first().click();
  await expect(tour).toHaveCount(0);

  // The "?" key shows the tour again, at the step where it was left.
  await page.locator('body').press('?');
  await expect(page.getByTestId('tour')).toBeVisible();
});
