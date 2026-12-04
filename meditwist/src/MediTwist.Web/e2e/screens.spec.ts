import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { takeEnterSlot } from './support/budget';
import { accessCode } from './support/codes';
import { open, stubSpeech, switchPersona } from './support/helpers';
import { statePath, type Workspace } from './support/workspaces';

/**
 * Screenshots for docs/sandbox/screens at device scale factor 2 (npm run screens). No access code is
 * ever visible: the code field is empty or masked, and the vendor console shows no issued code.
 * Headless Chromium has no speech voices, so a test voice is stubbed in to show the Listen button.
 */
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/sandbox/screens');
const HTN = '7a2e9c40-0000-4000-8000-000000002001';
const DESKTOP = { width: 1280, height: 860 };
const PHONE = { width: 390, height: 844 };

mkdirSync(OUT, { recursive: true });

async function shot(page: Page, name: string, fullPage = false): Promise<void> {
  await expect(page.locator('.state-loading')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage, mask: [page.locator('#code')], maskColor: '#E5E7EB', animations: 'disabled' });
}

function inWorkspace(ws: Workspace, viewport = DESKTOP) {
  test.use({ storageState: statePath(ws), viewport });
}

test.describe.configure({ mode: 'serial' });

test.describe('access', () => {
  test.use({ viewport: DESKTOP });
  test('access notice and persona chooser', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Enter the sandbox' })).toBeVisible();
    await shot(page, '01-access-notice');
    await page.locator('#notice').check();
    await page.locator('#code').fill(accessCode('harbourview'));
    await takeEnterSlot();
    await page.getByRole('button', { name: 'Enter the sandbox' }).click();
    await expect(page.getByRole('heading', { name: 'Choose who you are in this demo' })).toBeVisible();
    await expect(page.locator('#code')).toHaveCount(0);
    await shot(page, '02-access-personas', true);
  });
});

test.describe('harbourview desktop', () => {
  inWorkspace('harbourview');
  test('doctor', async ({ page }) => {
    await stubSpeech(page);
    await page.goto('/');
    await switchPersona(page, 'doctor');
    await open(page, '/');
    await shot(page, '03-home-doctor-harbourview', true);
    await open(page, '/search?q=blood%20pressure');
    await expect(page.locator('.results > li').first()).toBeVisible();
    await shot(page, '04-search-doctor-harbourview');
    await page.locator('.results > li').first().getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'In plain language' })).toBeVisible();
    await shot(page, '05-card-detail-doctor', true);
    await open(page, `/pathways/${HTN}`);
    await page.getByRole('tab', { name: 'Monitoring' }).click();
    await shot(page, '06-pathway-doctor-harbourview');
    await open(page, '/tools');
    await page.locator('#bmi-weightKg').fill('70');
    await page.locator('#bmi-heightM').fill('1.75');
    await page.locator('#bmi').getByRole('button', { name: 'Calculate' }).click();
    await shot(page, '07-tools-doctor');
  });

  test('lead', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'lead');
    await open(page, `/pathways/${HTN}?tab=roles`);
    await expect(page.locator('.role-column').first()).toBeVisible();
    await shot(page, '08-pathway-lead-role-views');
    await open(page, `/pathways/${HTN}?tab=compare`);
    await expect(page.locator('table mark').first()).toBeVisible();
    await shot(page, '09-pathway-lead-compare-local-universal');
    await open(page, `/builder/${HTN}`);
    await page.getByLabel(/Review interval after starting treatment/).fill('8');
    await expect(page.getByTestId('classification')).toContainText('Looser');
    await page.getByLabel(/Rationale/).fill('Stable patients in this clinic can be reviewed later (illustrative).');
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, '10-builder-lead-classification');
    await open(page, '/approvals');
    await page.locator('a.change-card').first().click();
    await expect(page).toHaveURL(/\/approvals\//);
    await shot(page, '11-approvals-lead-detail');
  });

  test('superadmin', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'superadmin');
    await open(page, '/config?key=voice.speed');
    await page.locator('#try-layer').selectOption('Department');
    await page.locator('#try-value').fill('1.5');
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByTestId('config-preview')).toBeVisible();
    await shot(page, '12-config-superadmin-lock-refused', true);
    await open(page, '/config?key=home.layout');
    await page.locator('#try-layer').selectOption('Department');
    await page.locator('#try-value').fill('search, pathways, tools, contacts');
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByTestId('config-preview')).toBeVisible();
    await page.getByTestId('config-preview').scrollIntoViewIfNeeded();
    await shot(page, '13-config-superadmin-impact');
    await open(page, '/insights');
    await expect(page.locator('figure.chart').first()).toBeVisible();
    await shot(page, '14-insights-superadmin', true);
    await open(page, '/audit');
    await expect(page.locator('[data-tour="audit-table"] tbody tr').first()).toBeVisible();
    await shot(page, '15-audit-superadmin');
    await open(page, '/demo');
    await shot(page, '16-demo-runsheet-superadmin');
    await open(page, '/setup');
    await shot(page, '17-setup-harbourview-live');
  });
});

test.describe('harbourview phone', () => {
  inWorkspace('harbourview', PHONE);
  test('doctor and patient on a phone', async ({ page }) => {
    await stubSpeech(page);
    await page.goto('/');
    await switchPersona(page, 'doctor');
    await open(page, '/search?q=sepsis');
    await expect(page.locator('.results > li').first()).toBeVisible();
    await shot(page, '18-search-doctor-phone');
    await switchPersona(page, 'patient');
    await open(page, `/patient/${HTN}`);
    await expect(page.locator('button[data-tour="listen"]').first()).toBeVisible();
    await shot(page, '19-patient-listen-phone');
  });
});

test.describe('desertrose', () => {
  inWorkspace('desertrose');
  test('Arabic, right to left', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'doctor');
    await open(page, '/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await shot(page, '20-rtl-home-desertrose-arabic');
    await open(page, `/search?q=${encodeURIComponent('ارتفاع ضغط الدم')}`);
    await expect(page.locator('.results > li').first()).toBeVisible();
    await shot(page, '21-rtl-search-desertrose-arabic');
    await open(page, `/pathways/${HTN}`);
    await shot(page, '22-rtl-pathway-desertrose-arabic');
  });
});

test.describe('desertrose phone', () => {
  inWorkspace('desertrose', PHONE);
  test('Arabic on a phone', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'doctor');
    await open(page, '/');
    await shot(page, '23-rtl-home-desertrose-phone');
  });
});

test.describe('lakeshore', () => {
  inWorkspace('lakeshore');
  test('setup wizard (nothing saved)', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'superadmin');
    await open(page, '/setup');
    await shot(page, '24-setup-lakeshore-wizard', true);
    await open(page, '/setup?step=specialties');
    await shot(page, '25-setup-lakeshore-specialties');
    await open(page, '/setup?step=overlays');
    await page.getByRole('button', { name: 'Use an edited copy' }).click();
    await expect(page.getByTestId('formulary-diff')).toBeVisible();
    await shot(page, '26-setup-lakeshore-formulary-diff', true);
    await open(page, '/setup?step=packs');
    await shot(page, '27-setup-lakeshore-packs');
  });
});

test.describe('rehearsal', () => {
  inWorkspace('rehearsal');
  test('refusal, merge, tour and offline', async ({ page }) => {
    await page.goto('/');
    await switchPersona(page, 'lead');
    const changes = (await (await page.request.get('/api/changes?status=Submitted')).json()) as { changeRequestId: string; authorUserId: string; kind: string; approvals: number }[];
    const own = changes.find(c => c.kind === 'Edit' && c.authorUserId.endsWith(':lead') && c.approvals === 0);
    expect(own, 'a submitted change by the lead (run npm run e2e first)').toBeTruthy();
    await open(page, `/approvals/${own!.changeRequestId}`);
    await page.getByTestId('decide').getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByTestId('refusal')).toBeVisible();
    await shot(page, '28-approvals-author-approval-refused-rehearsal');

    await open(page, '/updates');
    const openMerge = page.getByRole('link', { name: 'Open the proposed merge' }).first();
    await expect(openMerge, 'a proposed merge (run npm run e2e first)').toBeVisible();
    await shot(page, '29-updates-rehearsal');
    await openMerge.click();
    await expect(page.getByTestId('conflicts')).toBeVisible();
    await shot(page, '30-updates-merge-conflicts-rehearsal', true);

    await switchPersona(page, 'superadmin');
    await open(page, '/demo');
    await page.getByRole('button', { name: 'Start the tour' }).click();
    for (let i = 0; i < 4; i++) await page.getByTestId('tour').getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('[data-tour="config-tryit"]')).toHaveClass(/tour-target/);
    await page.waitForTimeout(600);
    await shot(page, '31-tour-superadmin-config');
    await page.getByTestId('tour').getByRole('button', { name: 'End tour' }).first().click();

    await switchPersona(page, 'doctor');
    await open(page, '/');
    await page.getByRole('button', { name: 'Download offline pack' }).click();
    await expect(page.getByTestId('offline-result')).toBeVisible();
    await page.getByTestId('offline-result').scrollIntoViewIfNeeded();
    await shot(page, '32-offline-pack-download');
    await open(page, '/offline');
    await page.locator('[data-tour="offline-list"]').getByRole('button', { name: /Hypertension in adults/ }).first().click();
    await shot(page, '33-offline-page');
  });
});

test.describe('platform', () => {
  inWorkspace('platform');
  test('vendor console', async ({ page }) => {
    await open(page, '/platform');
    await expect(page.getByTestId('workspaces')).toBeVisible();
    await expect(page.getByTestId('issued-code')).toHaveCount(0);
    await shot(page, '34-platform-console', true);
  });
});
