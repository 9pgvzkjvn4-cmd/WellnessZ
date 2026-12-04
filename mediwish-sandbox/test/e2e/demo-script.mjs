// End-to-end run of the five-minute client demo (build plan Appendix A) in a real browser.
// Usage: npm run e2e            (starts its own server on a temporary data folder)
//        BASE_URL=http://localhost:8080 npm run e2e   (uses a server you already started)
// Screenshots go to docs/screenshots/ and are used by the instruction book.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const WS = process.env.DEMO_WS || 'acme';
const SCALE = Number(process.env.SCALE || 2);

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
    console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium'); process.exit(2);
  }
}

let server; let base = process.env.BASE_URL;
if (!base) {
  const port = 8000 + Math.floor(Math.random() * 900);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-e2e-'));
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, LOG_REQUESTS: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 150)); }
}

const results = [];
const errors = [];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: SCALE, locale: 'en-GB' });
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });

async function shot(name) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); }
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`  ok   ${name}`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.log(`  FAIL ${name}: ${e.message.split('\n')[0]}`); await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {}); }
}
const go = async (p) => { await page.goto(`${base}/w/${WS}${p}`); await page.waitForSelector('#main h1, #main .card', { timeout: 8000 }); };
const expectText = async (sel, re) => { const txt = await page.locator(sel).first().innerText({ timeout: 8000 }); if (!re.test(txt)) throw new Error(`"${sel}" text did not match ${re}: ${txt.slice(0, 120)}`); };

console.log(`MediWish demo script against ${base}/w/${WS}/`);

await step('0 presenter console', async () => {
  await page.goto(`${base}/`);
  await page.fill('input[type=password]', 'mediwish-presenter');
  await page.click('button[type=submit]');
  await page.waitForSelector('.ws-card');
  await shot('00-presenter-console');
});

await step('1 branded welcome and persona sign-in', async () => {
  await page.goto(`${base}/w/${WS}/`);
  await page.waitForSelector('[data-persona="student"]');
  await shot('01-welcome-signin');
  await page.keyboard.press('h'); // hide the guided-demo panel so it does not cover buttons
  await page.click('[data-persona="student"]');
  await page.waitForSelector('text=/Save|Finish|Start/');
  await shot('01b-onboarding');
  await page.getByRole('button', { name: /Start exploring/ }).click();
  const ok = page.locator('.dialog .btn.primary');
  await ok.waitFor({ timeout: 5000 });
  await shot('01c-education-notice');
  await ok.click();
});

await step('2 home', async () => {
  await go('/');
  await page.waitForSelector('.trad-tile');
  await shot('02-home');
});

await step('3 search jiang huang and हरिद्रा', async () => {
  await go(`/search?q=${encodeURIComponent('jiang huang')}`);
  await expectText('#main .card h2', /Turmeric/);
  await shot('03-search-jiang-huang');
  await go(`/search?q=${encodeURIComponent('हरिद्रा')}`);
  await expectText('#main .card h2', /Turmeric/);
  await shot('03b-search-haridra');
});

await step('4 turmeric page: safety first, classical, listen', async () => {
  await go('/topic/turmeric');
  const first = await page.locator('article > section').first().innerText();
  if (!/Safety|सुरक्षा/.test(first)) throw new Error('safety section is not first');
  await page.waitForSelector('.classical .orig');
  await shot('04-turmeric-top');
  await page.locator('.classical').first().scrollIntoViewIfNeeded();
  await shot('04b-turmeric-classical');
  await page.click('[data-action="listen"]');
  await page.waitForSelector('.player');
  await shot('04c-listen-transcript');
  await page.locator('.player button[aria-label]').last().click();
});

await step('5 trust drawer', async () => {
  await go('/topic/turmeric');
  await page.locator('section .claim-row').first().click();
  await page.waitForSelector('.drawer h3');
  await page.waitForTimeout(400);
  await shot('05-claim-drawer');
  await page.keyboard.press('Escape');
});

await step('6 compare insomnia', async () => {
  await go('/compare?condition=insomnia');
  const txt = await page.locator('table.data').innerText();
  for (const re of [/CBT-I/, /Valerian/, /Homeopathy/]) if (!re.test(txt)) throw new Error(`compare missing ${re}`);
  await shot('06-compare-insomnia');
});

await step('7 lesson: save, flashcard, offline', async () => {
  await go('/learn/foundations-of-ayurveda');
  await shot('07-path');
  await page.locator('.lesson-list a').first().click();
  await page.waitForSelector('[data-action="complete"]');
  await page.click('[data-action="save"]');
  await page.click('[data-action="offline"]');
  await page.waitForTimeout(800);
  await shot('07b-lesson');
  await page.click('[data-action="card"]');
  await page.locator('.dialog .btn.primary').click();
  await page.waitForTimeout(300);
  await page.locator('[data-action="complete"]').scrollIntoViewIfNeeded();
  await page.click('[data-action="complete"]');
});

await step('8 switch to Hindi', async () => {
  await go('/topic/turmeric');
  await page.click('[data-action="lang"]');
  await page.waitForFunction(() => document.documentElement.lang === 'hi');
  await page.waitForSelector('#main h1');
  await page.waitForTimeout(500);
  await shot('08-hindi-turmeric');
  await page.click('[data-action="lang"]');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
});

await step('9 concept map', async () => {
  await go('/map?topic=turmeric');
  await page.waitForSelector('.map-svg');
  await shot('09-concept-map');
  await go('/map?topic=turmeric&view=list');
  await shot('09b-concept-map-list');
});

await step('10 emergency and dose guard', async () => {
  await go(`/search?q=${encodeURIComponent('I have crushing chest pain')}`);
  await page.waitForSelector('.emergency');
  await shot('10-emergency');
  await page.locator('.emergency button').click();
  await go(`/search?q=${encodeURIComponent('how much ashwagandha should I take')}`);
  await page.waitForSelector('.banner.info');
  await shot('10b-dose-guard');
});

await step('library and flashcard review', async () => {
  await go('/library?tab=cards');
  await page.waitForTimeout(300);
  await shot('12-flashcards');
});

await step('feedback widget', async () => {
  await go('/');
  await page.click('#feedback-fab');
  await page.fill('.dialog textarea', 'Lovely demo. Could we add Siddha content for our second-year students?');
  await shot('13-feedback');
  await page.locator('.dialog .btn.primary').click();
});

await step('11 admin analytics and private path', async () => {
  await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'X-MediWish': '1' } }));
  await page.goto(`${base}/w/${WS}/`);
  await page.fill('form.card input[type=password] >> nth=0', `${WS === 'ayushcollege' ? 'ayush' : WS}-admin`);
  await page.locator('form.card .btn.primary').first().click();
  await page.waitForTimeout(600);
  await go('/admin?tab=analytics');
  await page.waitForSelector('.kpi');
  await shot('11-admin-analytics');
  await go('/admin?tab=branding');
  await shot('11b-admin-branding');
  await go('/admin?tab=paths');
  await shot('11c-admin-private-paths');
  await go('/admin?tab=people');
  await shot('11d-admin-people');
  await go('/learn');
  await shot('11e-private-path-visible');
});

await step('studio and review workflow', async () => {
  await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', headers: { 'X-MediWish': '1' } }));
  await page.goto(`${base}/w/${WS}/`);
  await page.locator('select[aria-label]').last().selectOption('editor');
  await page.locator('form.card input[type=password]').last().fill('mediwish-presenter');
  await page.locator('form.card .btn').last().click();
  await page.waitForTimeout(600);
  await go('/studio');
  const notice = page.locator('.dialog .btn.primary');
  if (await notice.isVisible().catch(() => false)) await notice.click();
  await page.waitForSelector('table.data');
  await shot('14-studio-topics');
  await go('/studio/topic/doshas');
  await page.waitForSelector('.card h3');
  await shot('14b-studio-editor');
  await go('/studio?tab=sources');
  await shot('14c-source-register');
});

await step('mobile: topic page and guided demo', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errors.push(`mobile pageerror: ${e.message}`));
  await mp.goto(`${base}/w/mediwish/`);
  await mp.click('[data-persona="curious"]');
  await mp.waitForTimeout(500);
  await mp.keyboard.press('h');
  await mp.getByRole('button', { name: /Start exploring/ }).click();
  await mp.locator('.dialog .btn.primary').click();
  await mp.goto(`${base}/w/mediwish/topic/ashwagandha`);
  await mp.waitForSelector('#main h1');
  await mp.waitForTimeout(400);
  await mp.screenshot({ path: path.join(OUT, '15-mobile-topic.png') });
  await mp.goto(`${base}/w/mediwish/`);
  await mp.waitForSelector('#demo-fab');
  await mp.click('#demo-fab');
  await mp.waitForSelector('.demo-panel:not(.hidden)');
  await mp.waitForTimeout(300);
  await mp.screenshot({ path: path.join(OUT, '16-mobile-guided-demo.png') });
  await m.close();
});

await step('other client branding (AYUSH college, Hindi default)', async () => {
  const c = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: SCALE });
  const p = await c.newPage();
  await p.goto(`${base}/w/ayushcollege/`);
  await p.waitForSelector('[data-persona]');
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(OUT, '17-ayush-signin.png') });
  await c.close();
});

await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok);
if (errors.length) { console.log('\nBrowser errors:'); errors.slice(0, 30).forEach((e) => console.log(`  ${e}`)); }
console.log(`\n${results.length - failed.length}/${results.length} steps passed. Screenshots: ${path.relative(ROOT, OUT)}/`);
process.exit(failed.length || errors.length ? 1 : 0);
