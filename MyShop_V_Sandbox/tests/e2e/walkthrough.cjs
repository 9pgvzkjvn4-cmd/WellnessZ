// Browser walkthrough of the 25-minute demo script. Captures screenshots for the deployment guide and fails on
// server errors (HTTP 5xx) or uncaught page errors.
// Usage: node tests/e2e/walkthrough.cjs <baseUrl> <platformPassword> <platformTotpSecret> [outDir]
const { chromium } = require('playwright');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const [base = 'http://localhost:8080', pw = 'Platform-Dev-2026!', secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', outDir = 'docs/screenshots'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });

function totp(b32) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of b32.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
}

const problems = [];
let n = 0;
const steps = [];
async function shot(page, name, note) {
  await page.waitForTimeout(500);
  const file = path.join(outDir, `${String(++n).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  steps.push({ file: path.basename(file), note });
  console.log('shot', file);
}
function watch(page, label) {
  page.on('response', r => { if (r.status() >= 500) problems.push(`${label}: ${r.status()} ${r.url()}`); });
  page.on('pageerror', e => problems.push(`${label}: page error ${e.message}`));
}
const persona = async (page, p) => {
  await page.locator('.ribbon select').first().selectOption(p);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(800);
};

(async () => {
  const browser = await chromium.launch();
  const ctxOpts = { viewport: { width: 1366, height: 820 }, deviceScaleFactor: 2 };

  // 1. Platform operator: sign in, see clients, create an invite for demo-paris.
  const op = await (await browser.newContext(ctxOpts)).newPage(); watch(op, 'platform');
  await op.goto(`${base}/platform`);
  await op.fill('input[type=password]', pw); await op.click('text=Continue');
  await op.fill('input[inputmode=numeric]', totp(secret)); await op.click('button:has-text("Sign in")');
  await op.waitForSelector('text=Demo clients'); await op.waitForSelector('td >> text=demo-paris');
  await shot(op, 'platform-clients', 'Platform console: all demo clients, status, GMV, last reset time');
  await op.locator('tr', { hasText: 'demo-paris' }).locator('button:has-text("Manage")').click();
  await op.fill('.card input >> nth=0', 'Walkthrough');
  await op.click('button:has-text("Create invite link")');
  const link = (await op.locator('.notice.ok .code').first().textContent()).trim();
  await shot(op, 'platform-invite', 'Manage a client: reset, suspend, extend, delete, persona shortcuts and one-time invite links');
  await op.click('a:has-text("New demo client")');
  await shot(op, 'platform-new-client', 'Create a new demo client from a market template');

  // 2. Client opens the invite link (fresh browser = a different person).
  const page = await (await browser.newContext(ctxOpts)).newPage(); watch(page, 'client');
  await page.goto(new URL(link).pathname.startsWith('/t/') ? base + new URL(link).pathname : link);
  await page.waitForSelector('text=Start the demo');
  await shot(page, 'invite', 'Invite page: signs the viewer in as a presenter and shows the demo staff credentials');
  await page.click('button:has-text("Start the demo")');
  await page.waitForSelector('text=Club Lumière');
  await shot(page, 'store-home', 'Storefront (French by default): reorder reminders, Pulse, sponsored items, sandbox ribbon');
  await page.selectOption('.ribbon select[aria-label="Langue"]', 'en');
  await page.fill('header input', 'sunscreen'); await page.click('header button.primary');
  await page.waitForSelector('.product');
  await shot(page, 'store-search', 'Search with facets; sponsored items are always labelled');
  await page.locator('.product a.name').first().click();
  await page.waitForSelector('text=Add to cart');
  await shot(page, 'store-product', 'Product page: stock per store, element ratings, similar products');
  await page.click('button:has-text("Add to cart")'); await page.waitForSelector('text=Added');
  await page.click('header >> text=Cart'); await page.waitForSelector('text=Checkout');
  await page.click('button:has-text("Checkout")'); await page.waitForSelector('text=Test cards');
  await page.click('text=4000 0000 0000 3220');
  await shot(page, 'store-checkout', 'Checkout with sandbox test cards (FakePsp): approved, declined, 3-D Secure');
  await page.click('button:has-text("Place order")');
  await page.waitForSelector('text=3-D Secure check');
  await shot(page, 'store-3ds', 'Simulated 3-D Secure challenge');
  await page.click('.modal button:has-text("Approve")');
  await page.waitForSelector('text=Order placed');
  await shot(page, 'store-order', 'Order confirmation with live tracking timeline');
  await page.click('header >> text=Pulse'); await page.waitForSelector('text=Would buy');
  await page.locator('button:has-text("Would buy")').first().click(); await page.waitForTimeout(800);
  await shot(page, 'store-pulse', 'Pulse: shoppers say whether they would buy a product at a target price');
  await page.click('header >> text=Rewards'); await page.waitForSelector('text=History');
  await shot(page, 'store-rewards', 'Loyalty: balance, tier progress, brand-funded bonuses, ledger');

  // 3. Back office personas.
  await persona(page, 'owner'); await page.waitForSelector('text=Dashboard');
  await page.waitForSelector('.kpi');
  await shot(page, 'admin-kpis', 'Owner dashboard: KPI tree and daily GMV');
  await page.click('nav a:text-is("Shop configuration")'); await page.waitForSelector('text=Versions');
  await page.click('button:has-text("Save draft")'); await page.waitForTimeout(600);
  await page.click('button:has-text("Publish draft")'); await page.waitForSelector('text=Confirm with your authenticator');
  await page.click('button:has-text("Fill demo code")'); await page.waitForTimeout(400);
  await shot(page, 'admin-stepup', 'Publishing configuration needs step-up (authenticator); presenters can fill the demo code');
  await page.click('.modal button:has-text("Confirm")'); await page.waitForTimeout(1200);
  await persona(page, 'category'); await page.waitForSelector('text=Pulse board');
  await page.click('nav a:text-is("Pulse board")'); await page.waitForSelector('text=Committed');
  await shot(page, 'admin-pulse-board', 'Pulse board: committed buyers per district against the sourcing threshold');
  await page.click('nav a:text-is("Sourcing")'); await page.waitForSelector('button:has-text("Open")');
  const closedRow = page.locator('tr', { hasText: 'Closed' }).first();
  await (await closedRow.count() ? closedRow : page.locator('tr').nth(1)).locator('button:has-text("Open")').click();
  await page.waitForTimeout(1000);
  await shot(page, 'admin-sourcing', 'Sealed-bid sourcing: ranking with explanations, one-click purchase order');
  await persona(page, 'warehouse'); await page.waitForSelector('text=Pick & pack');
  await page.click('nav a:text-is("Pick & pack")'); await page.waitForSelector('text=Order No');
  await shot(page, 'admin-picks', 'Warehouse tablet view: pick, pack, ready');
  await persona(page, 'supplier'); await page.waitForSelector('text=Sourcing requests');
  await shot(page, 'partner-supplier', 'Supplier portal: sealed bids');
  await persona(page, 'rider'); await page.waitForSelector('text=My deliveries');
  await shot(page, 'partner-rider', 'Rider app: pick up, deliver, proof photo');
  await persona(page, 'brand'); await page.waitForSelector('text=Pulse campaigns');
  await shot(page, 'partner-brand', 'Brand portal: Pulse results by district (aggregated only)');
  await page.click('.ribbon button:has-text("Demo Inbox")'); await page.waitForSelector('h1:has-text("Demo Inbox")');
  await shot(page, 'inbox', 'Demo Inbox: every SMS and e-mail lands here');

  // 4. Another client in another market, Arabic right-to-left.
  await op.click('a:has-text("Clients")'); await op.waitForSelector('td >> text=demo-dubai');
  await op.locator('tr', { hasText: 'demo-dubai' }).locator('button:has-text("Manage")').click();
  const [dubai] = await Promise.all([op.context().waitForEvent('page'), op.click('.chips button:has-text("everyday")')]);
  watch(dubai, 'dubai');
  await dubai.waitForSelector('.product'); await dubai.waitForTimeout(800);
  await shot(dubai, 'store-dubai-rtl', 'A second client (Dubai, AED) in Arabic, right-to-left; fully isolated from Paris');

  await browser.close();
  fs.writeFileSync(path.join(outDir, 'steps.json'), JSON.stringify(steps, null, 2));
  if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
  console.log(`walkthrough ok: ${steps.length} screenshots`);
})().catch(e => { console.error(e); console.error(problems.join('\n')); process.exit(1); });
