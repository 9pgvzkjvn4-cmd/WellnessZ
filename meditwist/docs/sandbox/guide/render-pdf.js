// Renders an HTML file to an A4 PDF with the pre-installed Chromium (Playwright).
const { chromium } = require('playwright');
(async () => {
  const [input, output] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + input, { waitUntil: 'networkidle' });
  await page.pdf({ path: output, format: 'A4', printBackground: true, preferCSSPageSize: true,
    displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: '<div style="font:8px Helvetica,Arial,sans-serif;color:#6b7280;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>MediTwist Sandbox Guide · v1.0 · 4 December 2026</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' } });
  await browser.close();
  console.log('PDF written:', output);
})();
