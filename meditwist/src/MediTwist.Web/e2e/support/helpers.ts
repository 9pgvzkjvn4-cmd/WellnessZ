import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Switches persona inside the current workspace session (no access code needed). */
export async function switchPersona(page: Page, persona: string): Promise<void> {
  const af = await page.request.get('/api/antiforgery');
  expect(af.ok()).toBeTruthy();
  const { token, headerName } = (await af.json()) as { token: string; headerName: string };
  const res = await page.request.post('/sandbox/persona', { data: { persona }, headers: { [headerName]: token } });
  expect(res.status(), `switch to ${persona}`).toBe(200);
}

/** Opens a path and waits for the app shell (sandbox banner and main region) to render. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByTestId('sandbox-banner')).toBeVisible();
  await expect(page.locator('main#main')).toBeVisible();
  await expect(page.locator('.state-loading')).toHaveCount(0);
}

/** Runs axe (WCAG 2.1 A and AA) and fails on any serious or critical finding. */
export async function expectAccessible(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  const summary = bad.map(v => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`).join('\n');
  expect(bad, `axe on ${label}:\n${summary}`).toEqual([]);
  console.log(`[axe] ${label}: ${results.violations.length} findings, none serious or critical; ${results.passes.length} rules passed`);
}

/**
 * Test double for the device's speech synthesis (headless Chromium has no voices): offers one voice
 * per language and records what would be spoken, and at which rate, in window.__spoken.
 */
export async function stubSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const spoken: { text: string; lang: string; rate: number }[] = [];
    (window as unknown as { __spoken: typeof spoken }).__spoken = spoken;
    const voices = ['en-GB', 'hi-IN', 'ar-SA'].map(lang => ({ lang, name: `Test voice ${lang}`, default: false, localService: true, voiceURI: lang }));
    // A plain utterance class, so the fake voices above can be assigned to it.
    class FakeUtterance extends EventTarget {
      text: string; lang = ''; rate = 1; pitch = 1; volume = 1; voice: unknown = null;
      onend: ((e: Event) => void) | null = null; onerror: ((e: Event) => void) | null = null;
      constructor(text = '') { super(); this.text = text; }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true, writable: true });
    const synth = window.speechSynthesis;
    Object.defineProperty(synth, 'getVoices', { value: () => voices });
    Object.defineProperty(synth, 'speak', {
      value: (u: SpeechSynthesisUtterance) => {
        spoken.push({ text: u.text, lang: u.lang, rate: u.rate });
        setTimeout(() => (u as unknown as FakeUtterance).onend?.(new Event('end')), 50);
      }
    });
    Object.defineProperty(synth, 'cancel', { value: () => undefined });
  });
}
