import { expect, test } from '@playwright/test';
import { expectAccessible, open, stubSpeech, switchPersona } from './support/helpers';
import { statePath } from './support/workspaces';

const HTN = '7a2e9c40-0000-4000-8000-000000002001'; // HTN-ADULT, universal id

test.use({ storageState: statePath('harbourview') });

async function sectionTabs(page: import('@playwright/test').Page): Promise<string[]> {
  const tabs = page.locator('[data-tour="pathway-tabs"] [role="tab"]');
  await expect(tabs.first()).toBeVisible();
  return (await tabs.allTextContents()).map(t => t.trim());
}

test.describe('One pathway, every role (harbourview)', () => {
  test('doctor, nurse and patient see different sections', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'doctor');
    await open(page, `/pathways/${HTN}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('(illustrative)');
    await expect(page.getByText('Local variation').first()).toBeVisible();
    const doctor = await sectionTabs(page);
    expect(doctor).toContain('Dose');
    expect(doctor).toContain('Interactions');
    await page.getByRole('tab', { name: 'Dose' }).click();
    await expect(page.locator('.field-row.is-locked .padlock').first()).toBeVisible();
    await expectAccessible(page, 'pathway as doctor');

    // A doctor may not preview as another role: the server refuses.
    const refused = await page.request.get(`/api/pathways/${HTN}?asRole=Patient`);
    expect(refused.status()).toBe(403);
    expect((await refused.json()).code).toBe('pathway.previewForbidden');

    await switchPersona(page, 'nurse');
    await open(page, `/pathways/${HTN}`);
    const nurse = await sectionTabs(page);
    expect(nurse).not.toContain('Dose');
    expect(nurse).toContain('Administration');
    expect(nurse).toContain('Plain language');
    expect(nurse).not.toEqual(doctor);

    await switchPersona(page, 'patient');
    await open(page, `/pathways/${HTN}`);
    await expect(page).toHaveURL(new RegExp(`/patient/${HTN}`));
    await expect(page.locator('[role="tablist"]')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Questions to ask your care team' })).toBeVisible();
    await expect(page.locator('.nav-desktop [data-nav]')).toHaveText(['Home', 'My information']);
    // Listen: a button where the device has a voice, otherwise a plain explanation.
    await expect(page.locator('[data-tour="listen"]').first()).toBeVisible();
    const api = await page.request.get(`/api/pathways/${HTN}`);
    expect((await api.json()).allowedSections).toEqual(['PlainLanguage']);
    await expectAccessible(page, 'patient view');
  });

  test('the lead previews the pathway as another role', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'lead');
    await open(page, `/pathways/${HTN}`);
    await page.getByTestId('preview-role').selectOption('Nurse');
    await expect(page.getByText('Previewing as Nurse')).toBeVisible();
    expect(await sectionTabs(page)).not.toContain('Dose');
    await page.getByRole('button', { name: 'Compare with universal' }).click();
    await expect(page.locator('table mark').first()).toBeVisible();
  });

  test('Listen reads the plain-language text at the configured voice speed', async ({ page }) => {
    await stubSpeech(page);
    await page.goto('/');
    await switchPersona(page, 'patient');
    await open(page, `/patient/${HTN}`);
    const speed = (await (await page.request.get('/sandbox/context')).json()).voiceSpeed as number;
    await page.locator('button[data-tour="listen"]').first().click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken.length)).toBe(1);
    const spoken = await page.evaluate(() => (window as unknown as { __spoken: { text: string; lang: string; rate: number }[] }).__spoken[0]);
    expect(spoken.rate).toBeCloseTo(Math.min(2, Math.max(0.5, speed)));
    expect(spoken.lang).toBe('en-GB');
    expect(spoken.text).toContain('blood pressure');
  });
});

