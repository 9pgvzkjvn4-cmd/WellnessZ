// Builds docs/MediWish_Sandbox_Instruction_Book.pdf from the text below and docs/screenshots/*.png.
// Usage: npm run book   (needs Playwright with Chromium; run `npm run e2e` first to refresh the screenshots)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const DOCS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DOCS, '..');
const SHOTS = path.join(DOCS, 'screenshots');
const OUT = path.join(DOCS, 'MediWish_Sandbox_Instruction_Book.pdf');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium'); process.exit(2); }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const img = (name, caption, cls = '') => {
  const f = path.join(SHOTS, `${name}.png`);
  if (!fs.existsSync(f)) { console.warn(`  missing screenshot ${name}.png`); return ''; }
  return `<figure class="${cls}"><img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}" alt=""><figcaption>${caption}</figcaption></figure>`;
};
const table = (head, rows, cls = '') => `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const code = (s) => `<pre>${esc(s)}</pre>`;
const note = (title, body, kind = 'info') => `<div class="note ${kind}"><b>${title}</b> ${body}</div>`;

const DEMO = [
  ['1', 'Branded welcome', '01-welcome-signin', 'Open the client\'s workspace. Their logo, colours and welcome line are already in place. Pick the <b>Student</b> persona (or Curious for a lay audience), choose English and Hindi, and press <b>Start exploring</b>.',
    '"This is your own MediWish: your logo, your colours. There is no account or password for the demo: I pick a persona."'],
  ['2', 'Home', '02-home', 'Show today\'s lesson, the learning paths with progress, and the twelve tradition tiles.',
    '"Twelve traditions, each in its own words, with modern evidence alongside."'],
  ['3', 'Search in any language', '03-search-jiang-huang', 'Search <code>jiang huang</code>, then <code>हरिद्रा</code>. Both land on Turmeric, with each tradition\'s name and its best badge.',
    '"Chinese pinyin or Sanskrit in Devanagari: it is the same herb, and MediWish knows that."'],
  ['4', 'Turmeric page', '04-turmeric-top', 'Point out the safety alerts first (blood thinners, liver injury), then scroll to the classical source in Devanagari with transliteration. Press <b>Listen</b>: the transcript highlights each word.',
    '"Safety always comes first. Then the original source, in its own script, and the research."'],
  ['5', 'Two ratings, one claim', '05-claim-drawer', 'Click any claim. The drawer shows the authenticity tier (how trustworthy the source is) and the evidence badge (how well it works) side by side, with sources and reviewers.',
    '"Two questions people mix up: is this really what the tradition says, and does it work? We answer both, separately."'],
  ['6', 'Compare: insomnia', '06-compare-insomnia', 'Every approach to insomnia on one screen: safety alerts first, then by strength of evidence. CBT-I is Strong; valerian, ashwagandha and acupuncture are Limited; homeopathy is Not supported. <b>Print</b> makes a one-page handout.',
    '"One honest page a doctor and a patient can look at together."'],
  ['7', 'Learn', '07b-lesson', 'Open Foundations of Ayurveda, lesson 1. Press <b>Save</b>, <b>Make flashcard</b>, and <b>Download for offline</b>. You can turn on airplane mode to prove it.',
    '"Five-minute lessons that work on the train, with spaced-repetition flashcards."'],
  ['8', 'Switch to Hindi', '08-hindi-turmeric', 'Tap <b>हि</b> in the header. The interface, the content and the narration voice all switch. The banner says the Hindi is a machine draft until a language reviewer approves it.',
    '"Everything follows the language, and we are honest about what is reviewed."'],
  ['9', 'Concept map', '09-concept-map', 'Turmeric in the centre: its names in each tradition, what it is studied for, and the warfarin interaction in red. Click any line to open the claim behind it. <b>List view</b> gives the same information for screen readers.',
    '"The whole web of knowledge, and every line is backed by a source."'],
  ['10', 'Emergency safety net', '10-emergency', 'Search <code>I have crushing chest pain</code> (or <code>सीने में तेज़ दर्द</code>). MediWish stops and shows local emergency numbers before anything else. Then search <code>how much ashwagandha should I take</code>: you get a "talk to a clinician" card, never a dose.',
    '"It is education, not advice, and the safety net is built in."'],
  ['11', 'Admin: analytics and private content', '11-admin-analytics', 'Press <b>Go</b> on step 11 and enter the admin code (for example <code>acme-admin</code>). Show the client\'s own analytics from this demo, then <b>Private paths</b>: content only their staff can see.',
    '"Your own dashboard, your own private material, and a reset button when the trial ends."'],
];

const css = `
@page { size: A4; margin: 18mm 16mm 20mm; }
@page :first { margin: 0; }
* { box-sizing: border-box; }
body { font-family: Inter, 'Segoe UI', Roboto, Arial, sans-serif; color: #13221f; font-size: 10.2pt; line-height: 1.5; margin: 0; }
@font-face { font-family: Inter; src: url('${pathToFileURL(path.join(ROOT, 'public/fonts/inter-latin-wght-normal.woff2')).href}'); font-weight: 100 900; }
@font-face { font-family: Fraunces; src: url('${pathToFileURL(path.join(ROOT, 'public/fonts/fraunces-latin-wght-normal.woff2')).href}'); font-weight: 100 900; }
@font-face { font-family: 'Noto Sans Devanagari'; src: url('${pathToFileURL(path.join(ROOT, 'public/fonts/noto-sans-devanagari-devanagari-wght-normal.woff2')).href}'); font-weight: 100 900; }
body, code, pre { font-family: Inter, 'Noto Sans Devanagari', sans-serif; }
h1, h2, h3 { font-family: Fraunces, Georgia, serif; color: #0b3b36; line-height: 1.2; }
h1 { font-size: 24pt; margin: 0 0 6mm; page-break-before: always; border-bottom: 3px solid #f5b54a; padding-bottom: 3mm; }
h1 .num { color: #0f766e; margin-right: 3mm; }
h2 { font-size: 14pt; margin: 7mm 0 2mm; }
h3 { font-size: 11.5pt; margin: 5mm 0 1.5mm; }
h2, h3 { page-break-after: avoid; break-after: avoid; }
p { margin: 0 0 2.6mm; }
ul, ol { margin: 0 0 3mm; padding-left: 6mm; }
li { margin-bottom: 1mm; }
code { background: #eef5f3; border-radius: 3px; padding: 0 3px; font-size: 9.2pt; font-family: ui-monospace, 'Cascadia Mono', Menlo, Consolas, 'Noto Sans Devanagari', monospace; }
pre { background: #0f1f1c; color: #e6f2ef; border-radius: 6px; padding: 3mm 4mm; font-size: 8.6pt; white-space: pre-wrap; font-family: ui-monospace, Menlo, Consolas, monospace; page-break-inside: avoid; margin: 0 0 3mm; }
table { border-collapse: collapse; width: 100%; margin: 1mm 0 4mm; font-size: 9pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th { background: #0f766e; color: #fff; text-align: left; padding: 1.6mm 2mm; font-weight: 600; }
td { border-bottom: 1px solid #dde7e4; padding: 1.6mm 2mm; vertical-align: top; }
tbody tr:nth-child(even) td { background: #f7faf9; }
figure { margin: 2mm 0 5mm; page-break-inside: avoid; }
figure img { width: 100%; border: 1px solid #cfdcd8; border-radius: 6px; display: block; }
figure.phone { width: 48%; display: inline-block; vertical-align: top; margin-right: 2%; }
figure.half img { width: 78%; margin: 0 auto; }
figcaption { font-size: 8.4pt; color: #52605d; margin-top: 1.4mm; text-align: center; }
.note { border-left: 4px solid #0f766e; background: #eef7f5; padding: 2.4mm 3.4mm; border-radius: 0 6px 6px 0; margin: 2mm 0 4mm; page-break-inside: avoid; }
.note.warn { border-color: #d97706; background: #fff7e8; }
.note.stop { border-color: #b91c1c; background: #fdeeee; }
.cover { height: 297mm; display: flex; flex-direction: column; justify-content: space-between; background: linear-gradient(160deg, #0f766e, #0b3b36); color: #fff; margin: 0; padding: 34mm 24mm 26mm; page-break-after: always; }
.cover h1 { color: #fff; border: 0; font-size: 36pt; page-break-before: avoid; margin: 0; }
.cover .kicker { color: #f5b54a; letter-spacing: .18em; font-weight: 700; font-size: 10pt; text-transform: uppercase; margin-bottom: 6mm; }
.cover .sub { font-size: 15pt; opacity: .92; margin-top: 6mm; max-width: 140mm; }
.cover .meta { font-size: 9.5pt; opacity: .85; }
.cover .badges span { display: inline-block; border: 1px solid rgba(255,255,255,.5); border-radius: 99px; padding: 1mm 3mm; margin: 0 2mm 2mm 0; font-size: 9pt; }
.toc ol { columns: 2; font-size: 10.5pt; }
.step { page-break-inside: avoid; margin-bottom: 4mm; }
.step figure img { width: 68%; margin: 0 auto; }
.step figure { margin-bottom: 2mm; }
.step h3 .n { display: inline-block; width: 7mm; height: 7mm; line-height: 7mm; text-align: center; border-radius: 50%; background: #f5b54a; color: #13221f; font-family: Inter, sans-serif; font-size: 9.5pt; margin-right: 2mm; }
.say { font-style: italic; color: #0b3b36; background: #fff8e8; border-radius: 6px; padding: 1.6mm 3mm; margin-bottom: 2mm; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 5mm; }
.kbd { display: inline-block; border: 1px solid #9fb3ae; border-bottom-width: 2px; border-radius: 4px; padding: 0 2mm; font-weight: 700; font-size: 9pt; background: #fff; }
.check li { list-style: none; margin-left: -5mm; }
.check li::before { content: '☐  '; color: #0f766e; }
.small { font-size: 8.6pt; color: #52605d; }
`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${css}</style></head><body>

<section class="cover">
  <div>
    <div class="kicker">MediWish · Client demo sandbox</div>
    <h1>Instruction book</h1>
    <div class="sub">Install, configure and present the MediWish multi-client sandbox: one honest library of twelve medical traditions, branded for each prospective client.</div>
  </div>
  <div class="badges"><span>Windows · macOS · Linux · Docker</span><span>English + हिन्दी</span><span>Works offline</span><span>Five-minute guided demo</span></div>
  <div class="meta">Version ${VERSION} · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}<br>Built from the MediWish Sandbox Build Plan v1.0 (sections 2 to 9, 12 and Appendix A).<br>Educational demo, not medical advice.</div>
</section>

<section class="toc"><h2 style="margin-top:0">Contents</h2><ol>
<li>What the sandbox is</li><li>What is in the package</li><li>Install and start</li><li>Configuration (.env)</li><li>Client workspaces</li><li>Signing in: personas, admins and staff</li><li>The five-minute client demo</li><li>More to show: learner features</li><li>Content Studio and the review workflow</li><li>AI drafting pipeline</li><li>Analytics, feedback, reset and debrief</li><li>Safety, privacy and compliance</li><li>Troubleshooting</li><li>Limitations and what to verify</li><li>Quick reference card</li></ol></section>

<h1><span class="num">1</span>What the sandbox is</h1>
<p>MediWish is an education-only library of twelve medical traditions: Modern medicine, Ayurveda, Traditional Chinese Medicine, Unani, Siddha, Sowa Rigpa, Kampo, Homeopathy, Western herbal medicine, Naturopathy, Yoga and Indigenous medicine. It describes what each tradition says in its own terms and shows, next to it, what modern research has found.</p>
<p>Every claim carries <b>two separate ratings</b>, and that is the heart of the demo:</p>
${table(['Rating', 'Question it answers', 'Values'], [
  ['<b>Authenticity tier</b>', 'Is this really what the source says, and how trustworthy is the source?', 'A (pharmacopoeia, systematic review, guideline) · B (classical text, trial) · C (fact sheet, textbook) · D (oral knowledge with documented consent). Marketing is excluded.'],
  ['<b>Evidence badge</b>', 'How well does it work, according to research?', 'Strong · Moderate · Limited · Traditional use · Not supported · Safety alert'],
])}
<p>The sandbox is <b>multi-client</b>. Each prospective client (a hospital group, an AYUSH college, an insurer and so on) gets its own workspace with its own address, logo, colours, traditions, languages, invited people, private learning paths, analytics and reset button. All workspaces read one shared, reviewed core library, and no client ever sees another client's private content or data.</p>
${note('Positioning.', 'MediWish never asks for personal health information and never gives doses, diagnoses or cure claims. A watermark on every screen says "Sandbox · educational demo · not medical advice".')}
<h2>What is ready to show</h2>
${table(['Area', 'In this package'], [
  ['Library', '61 topics (50 published, 11 left as drafts for the review workflow), 245 claims, 219 cited sources, 12 tradition overviews'],
  ['Learning', '3 learning paths, 19 five-minute lessons with quizzes, saved items, notes, flashcards with spaced repetition (FSRS)'],
  ['Search', 'Any name in any script: English, Latin binomial, Sanskrit/Hindi in Devanagari or transliteration, Chinese characters or pinyin, misspellings'],
  ['Trust', 'Safety-first topic pages, claim drawer with sources and reviewers, compare view, concept map'],
  ['Languages', 'English and Hindi interface and content (Hindi labelled as machine draft), narration with word highlighting'],
  ['Clients', '4 demo workspaces, presenter console, branding, invites, analytics, feedback, guided demo, reset, expiry'],
  ['Staff', 'Content Studio, review queue, source register, issue triage, AI drafting pipeline with log'],
])}

<h1><span class="num">2</span>What is in the package</h1>
${code(`MediWish_Sandbox_v${VERSION}/
  start-windows.bat         One-click start on Windows
  start-mac-linux.sh        One-click start on macOS and Linux
  docker-compose.yml        Run in Docker (docker compose up -d)
  Dockerfile
  .env.example              All settings, with defaults and explanations
  README.md                 One-page summary
  CLAUDE.md                 Rules for anyone extending the code with Claude Code
  package.json              Commands (npm start, npm test, ...)
  server/                   The application server and database rules
  public/                   The web app (installable, works offline)
  content/                  The core library: topics, sources, paths, safety triggers, workspaces
  cli/                      Command-line tools (workspaces, reset, content check, AI drafting)
  test/                     Automated tests and the browser demo script
  docs/
    MediWish_Sandbox_Instruction_Book.pdf   This book
    RUNBOOK.md              Operating the sandbox through a client trial
    LICENCE_REGISTER.md     Every source with tier, type and reuse permission
    PLAN_MAPPING.md         Build plan components and where each is implemented
    MediWish_Sandbox_Build_Plan.pdf         The original build plan
    build-book.mjs          Rebuilds this book (npm run e2e, then npm run book)`)}
<h2>Requirements</h2>
${table(['Item', 'Requirement'], [
  ['Computer', 'Any Windows 10/11, macOS 12+ or Linux laptop. 200 MB free disk space. No internet needed after unzipping.'],
  ['Runtime', '<b>Node.js 22.13 or newer</b> (free, from nodejs.org; choose the LTS installer). No other software or npm packages.'],
  ['Browser', 'Chrome or Edge (recommended for narration voices and subdomains), Safari or Firefox.'],
  ['Narration in Hindi', 'A Hindi voice on the presenting device. Windows: Settings › Time & language › Speech › add Hindi. macOS: System Settings › Accessibility › Spoken content › System voice › Manage voices › Hindi. Android and iOS usually include one.'],
  ['Optional', 'Docker Desktop (to run in a container); Playwright (to re-run the browser tests and rebuild this book); a Claude API key or <code>ant auth login</code> (for AI drafting).'],
])}

<h1><span class="num">3</span>Install and start</h1>
<h2>Windows</h2>
<ol><li>Install Node.js 22 LTS from <b>nodejs.org</b> (accept the defaults).</li><li>Unzip <code>MediWish_Sandbox_v${VERSION}.zip</code> to a folder such as <code>Documents\\MediWish</code>. Do not run it from inside the zip.</li><li>Double-click <b>start-windows.bat</b>. If Windows SmartScreen asks, choose <i>More info › Run anyway</i>.</li><li>A black window shows the server log, and your browser opens <b>http://localhost:8080/</b>. Keep the window open during the demo. Close it to stop the sandbox.</li></ol>
<h2>macOS and Linux</h2>
<ol><li>Install Node.js 22 LTS (macOS installer from nodejs.org, or your Linux package manager / nvm).</li><li>Unzip the package, open Terminal in the folder and run:</li></ol>
${code('./start-mac-linux.sh')}
<p>On macOS you can also right-click the file › Open With › Terminal the first time. The script checks your Node version, creates <code>.env</code> from the example and opens the browser.</p>
<h2>Any terminal</h2>
${code(`npm start            # same as the start scripts, without opening a browser
npm run dev          # restarts automatically when you edit the code`)}
<h2>Docker</h2>
${code(`docker compose up -d       # build and start in the background
docker compose logs -f     # see the start-up message and admin codes
docker compose down        # stop (data is kept in the volume "mediwish-data")`)}
<h2>What you see on first start</h2>
<p>The first start loads the core library into a new database in <code>data/</code> and creates the four demo workspaces. The log prints every address:</p>
${code(`  MediWish sandbox ${VERSION} is running.
  Presenter console:  http://localhost:8080/   (passcode: mediwish-presenter, change it in .env)
  MediWish Showcase      http://localhost:8080/w/mediwish/
  Acme Health            http://localhost:8080/w/acme/
  Demo AYUSH College     http://localhost:8080/w/ayushcollege/
  Harbor Wellness        http://localhost:8080/w/harbor/

  Workspace admin codes (shown once, also in content/workspaces.json):
    mediwish       mediwish-admin
    acme           acme-admin
    ayushcollege   ayush-admin
    harbor         harbor-admin`)}
${note('Start completely fresh at any time:', 'stop the sandbox, delete the <code>data</code> folder, start again. Everything is recreated in a few seconds.')}
<h2>Check the installation (optional)</h2>
${code(`npm test              # 23 automated checks: tenancy, hard rules, safety net (EN+HI), search, FSRS, pipeline
npm run content:check # validates every topic in content/ against the six hard rules`)}

<h1><span class="num">4</span>Configuration (.env)</h1>
<p>All settings are optional. The start scripts copy <code>.env.example</code> to <code>.env</code>. Edit <code>.env</code> in any text editor and restart the sandbox. Environment variables override the file.</p>
${table(['Setting', 'Default', 'What it does'], [
  ['<code>PORT</code>', '8080', 'Port the sandbox listens on. Change it if 8080 is in use. The Windows script opens 8080, so adjust the address in the browser.'],
  ['<code>HOST</code>', '0.0.0.0', 'Network interface. Use <code>127.0.0.1</code> to keep the sandbox private to the laptop.'],
  ['<code>PUBLIC_URL</code>', '(empty)', 'The public address when hosted online, used in copied links. Example: <code>https://demo.example.com</code>'],
  ['<code>BASE_DOMAIN</code>', 'demo.localhost', 'Client subdomains are <code>{slug}.BASE_DOMAIN</code>, for example <code>acme.demo.localhost:8080</code>.'],
  ['<code>DATA_DIR</code>', './data', 'Database, uploaded logos and AI drafts.'],
  ['<code>PLATFORM_PASSCODE</code>', 'mediwish-presenter', '<b>Change before any shared demo.</b> Opens the presenter console and staff personas.'],
  ['<code>SESSION_SECRET</code>', '(generated)', 'Signs sign-in cookies. Generated in <code>DATA_DIR</code> if empty.'],
  ['<code>SECURE_COOKIES</code>', 'false', 'Set to <code>true</code> when served over HTTPS.'],
  ['<code>SESSION_DAYS</code>', '14', 'How long a sign-in lasts.'],
  ['<code>RATE_LIMIT_PER_MINUTE</code>', '1200', 'API requests per minute per address. Sign-in attempts are limited separately to 60.'],
  ['<code>NIGHTLY_RESET</code> / <code>RESET_HOUR</code>', 'true / 2', 'Nightly housekeeping: closes expired workspaces and purges their learner data after the grace period.'],
  ['<code>EXPIRED_DATA_GRACE_DAYS</code>', '30', 'Days before learner data of an expired workspace is deleted. Analytics are anonymised.'],
  ['<code>LOG_REQUESTS</code>', 'false', 'Log every request in the terminal.'],
  ['<code>CLAUDE_DRAFT_MODEL</code>', 'claude-opus-5-5', 'Model used by the AI drafting pipeline (chapter 10).'],
  ['<code>ANTHROPIC_API_KEY</code>', '(empty)', 'Optional key for AI drafting. Alternatively sign in once with <code>ant auth login</code>.'],
  ['<code>NCBI_API_KEY</code>', '(empty)', 'Optional. Raises the PubMed limit from 3 to 10 requests a second.'],
  ['<code>PIPELINE_OFFLINE</code>', 'false', '<code>true</code>: the pipeline never touches the network.'],
])}
${note('Hosting online.', 'Put the sandbox behind HTTPS (any reverse proxy or a platform such as Render, Railway or Fly.io running the Dockerfile), set <code>PUBLIC_URL</code>, <code>SECURE_COOKIES=true</code> and a new <code>PLATFORM_PASSCODE</code>, and give each client fresh admin codes.', 'warn')}

<h1><span class="num">5</span>Client workspaces</h1>
<p>A workspace is one client's branded copy of MediWish. Four are created on first start:</p>
${table(['Workspace', 'Persona of the client', 'Address', 'Admin code', 'Notes'], [
  ['MediWish Showcase', 'Your own showcase', '/w/mediwish/', 'mediwish-admin', 'All 12 traditions, English first'],
  ['Acme Health', 'Hospital group', '/w/acme/', 'acme-admin', 'Private path "Herb–drug interactions"'],
  ['Demo AYUSH College', 'University / AYUSH college', '/w/ayushcollege/', 'ayush-admin', 'Hindi first, 8 traditions, private Dravyaguna module'],
  ['Harbor Wellness', 'Insurer, United Kingdom', '/w/harbor/', 'harbor-admin', 'UK emergency numbers (999/111)'],
])}
<h2>The presenter console</h2>
<p>Open <b>http://localhost:8080/</b> and enter the presenter passcode. Each workspace card has: <b>Open</b> (path address), <b>Subdomain</b> (for example <code>acme.demo.localhost:8080</code>), <b>Copy link</b>, <b>+30 days</b>, <b>Pause</b> and <b>Reset</b>. <b>Reseed content</b> reloads the core library from <code>content/</code>.</p>
${img('00-presenter-console', 'Presenter console: one card per client workspace, and the form to create a new one below.')}
<h2>Create a workspace for a new client (about five minutes)</h2>
<p><b>From the console:</b> fill in <i>Create a client workspace</i> at the bottom of the page: client name, slug (the address, lowercase), type, colours, traditions, languages, default language, region (sets the emergency numbers) and expiry. The admin code is shown once: copy it.</p>
<p><b>From the command line:</b></p>
${code(`npm run workspace:create -- --slug globex --name "Globex Care" \\
    --logo ./globex-logo.png --colors "#7c3aed,#f59e0b" \\
    --traditions ayurveda,tcm,yoga,modern --languages en,hi --default-language en \\
    --region IN --days 60 --archetype hospital --welcome "Staff learning library"

  Created Globex Care (globex), expires 2027-02-02.
  Path link:       http://localhost:8080/w/globex/
  Subdomain link:  http://globex.demo.localhost:8080/
  Admin code:      k3v9-...   (shown once; store it in your password manager)`)}
${table(['Option', 'Meaning'], [
  ['<code>--slug</code>, <code>--name</code>', 'Required. The slug is the address: 2 to 40 lowercase letters and digits.'],
  ['<code>--logo</code>', 'PNG, JPEG, SVG or WebP, up to 1 MB. You can also upload it later in Admin › Branding.'],
  ['<code>--colors</code>', 'Primary and accent colours, for example <code>"#1D4ED8,#F59E0B"</code>.'],
  ['<code>--traditions</code>', '<code>all</code> or a list: modern, ayurveda, tcm, unani, siddha, sowa_rigpa, kampo, homeopathy, western_herbal, naturopathy, yoga, indigenous.'],
  ['<code>--languages</code>, <code>--default-language</code>', '<code>en</code>, <code>hi</code> or both.'],
  ['<code>--region</code>', 'IN, GB, US, AU, ... Controls the emergency numbers shown.'],
  ['<code>--expires</code> / <code>--days</code>', 'Expiry date or number of days (default 90).'],
  ['<code>--no-drafts</code>', 'Hide draft topics from learners (by default drafts are visible with a "Draft" banner, which is useful in demos).'],
  ['<code>--admin-code</code>', 'Choose the admin code yourself instead of a random one.'],
])}
<p>List all workspaces with <code>npm run workspace:list</code>.</p>
<h2>Subdomain addresses</h2>
<p><code>http://acme.demo.localhost:8080/</code> works in Chrome, Edge and Firefox on any computer without setup, because <code>*.localhost</code> always points to your own machine. In Safari, or for a real domain, use the path address <code>/w/acme/</code> or point a wildcard DNS record (<code>*.demo.example.com</code>) at the server and set <code>BASE_DOMAIN</code>.</p>
<h2>Branding, private paths and people (workspace admin)</h2>
<p>Sign in with the admin code (chapter 6), then open <b>Admin</b> in the header.</p>
<div class="two">${img('11b-admin-branding', 'Branding: name, colours with live preview, logo upload, welcome line, traditions, languages.')}${img('11c-admin-private-paths', 'Private paths: a learning path in the client\'s own words, visible only in this workspace.')}</div>
<ul><li><b>Branding:</b> changes apply immediately for everyone in the workspace.</li><li><b>Content:</b> choose traditions and languages, show or hide drafts, turn the guided demo on or off.</li><li><b>Private paths:</b> add lessons as plain text. The same cure-language and dose checks apply, so "cures" or "take 500 mg" is refused.</li><li><b>People:</b> create invite links with a role (learner, editor, admin), an expiry (30 to 90 days) and a maximum number of uses. Testers open the link, type a display name and are in. No password and no health data.</li></ul>
${img('11d-admin-people', 'People: members, roles and invite links.')}

<h1><span class="num">6</span>Signing in: personas, admins and staff</h1>
${img('01-welcome-signin', 'The sign-in page of a client workspace: persona buttons, admin code and staff sign-in.')}
${table(['Who', 'How', 'What they can do'], [
  ['<b>Learner personas</b>: Curious, Student, Practitioner, Researcher', 'One click on the sign-in page. No account.', 'Everything a learner does. The persona sets the default depth of content (Curious: plain words; Researcher: full detail and sources).'],
  ['<b>Workspace admin</b>', 'Type the admin code on the sign-in page (for example <code>acme-admin</code>).', 'Admin pages for that workspace only: analytics, branding, private paths, people, feedback, reset.'],
  ['<b>Staff personas</b>: Editor, Evidence reviewer, Tradition expert, Safety reviewer, Language reviewer, Platform admin', 'Choose the persona under <i>Staff sign-in</i> and enter the presenter passcode.', 'Content Studio: edit, review, approve, publish (chapter 9). Each reviewer can approve only their own kind of review.'],
  ['<b>Invited testers</b>', 'Invite link from Admin › People.', 'The role in the invite.'],
  ['<b>Presenter</b>', 'Console at <code>/</code> with the passcode.', 'Create, extend, pause and reset workspaces; reseed the library.'],
])}
<p>A sign-in is tied to one workspace: signing in at Acme does not give access to Harbor. After a persona sign-in, a short onboarding asks for languages, narrator voice and level, and an education notice appears once.</p>
<div class="two">${img('01b-onboarding', 'Onboarding: languages, voice and level.')}${img('01c-education-notice', 'The one-time education notice.')}</div>

<h1><span class="num">7</span>The five-minute client demo</h1>
<p>This is the script from Appendix A of the build plan. It is built into the app: press <b>Guided demo</b> (bottom left) in any workspace, and a panel tells you what to say and does each step for you when you press <b>Go</b>.</p>
${table(['Key', 'Action'], [['<span class="kbd">N</span>', 'Next step (and do it)'], ['<span class="kbd">P</span>', 'Previous step'], ['<span class="kbd">G</span>', 'Do the current step again'], ['<span class="kbd">L</span>', 'Press Listen on the page'], ['<span class="kbd">E</span>', 'Show the emergency card'], ['<span class="kbd">H</span>', 'Hide or show the panel'], ['<span class="kbd">?</span>', 'Shortcut help']])}
<p class="small">Shortcuts are ignored while you type in a field. The panel remembers its step per workspace, so you can rehearse in one tab and present in another.</p>
<h2>Presenter checklist (the day before)</h2>
<ul class="check"><li>Start the sandbox on the presenting laptop and open the client's workspace in Chrome or Edge.</li><li>Check that the logo, colours and welcome line are the client's own (Admin › Branding).</li><li>Test narration in English and Hindi (Listen on Turmeric). Install a Hindi voice if needed (chapter 2).</li><li>Reset the workspace so the analytics show only the demo (Admin › Reset, or console).</li><li>Have the admin code ready for step 11, and a private path already added.</li><li>Zoom the browser to 110–125% for a projector. Close other tabs and notifications.</li><li>Optional: download one lesson for offline use and test airplane mode.</li></ul>
${DEMO.map(([n, title, shot, doIt, say]) => `<div class="step"><h3><span class="n">${n}</span>${title}</h3><p>${doIt}</p><div class="say">${say}</div>${img(shot, `Step ${n}: ${title}`)}</div>`).join('')}
<h2>Supporting screens for the demo steps</h2>
<div class="two">${img('03b-search-haridra', 'Step 3: the same result for हरिद्रा.')}${img('04b-turmeric-classical', 'Step 4: classical source with transliteration and translation.')}</div>
<div class="two">${img('04c-listen-transcript', 'Step 4: narration with highlighted transcript, speed and voice.')}${img('07-path', 'Step 7: the learning path with progress.')}</div>
<div class="two">${img('09b-concept-map-list', 'Step 9: the accessible list view of the concept map.')}${img('10b-dose-guard', 'Step 10: a dose question gets a clinician card, never a number.')}</div>
${img('11e-private-path-visible', 'Step 11: the private path appears for this client\'s learners only.')}

<h1><span class="num">8</span>More to show: learner features</h1>
<h2>Library, notes and flashcards</h2>
<p><b>Library</b> keeps saved topics and lessons, notes (from the note button on any topic), and flashcards. Flashcards are scheduled with FSRS spaced repetition: grade each card Again, Hard, Good or Easy and it comes back just before you would forget it.</p>
${img('12-flashcards', 'Flashcards due for review, with the next interval shown on each grade button.')}
<h2>Feedback</h2>
<p>The <b>Feedback</b> button (bottom right) lets testers send a comment, a rating and the page they were on. Admins read it in Admin › Feedback and export it to CSV.</p>
${img('13-feedback', 'The feedback dialog.', 'half')}
<h2>Phone, install and offline</h2>
<p>The same address works on a phone. In Chrome or Safari, use <i>Add to Home screen</i> to install MediWish as an app. Lessons downloaded with <b>Download for offline</b> open without a connection, and the app shell always loads.</p>
<div>${img('15-mobile-topic', 'Phone: a topic page.', 'phone')}${img('16-mobile-guided-demo', 'Phone: the guided demo panel.', 'phone')}</div>
<h2>A Hindi-first client</h2>
${img('17-ayush-signin', 'Demo AYUSH College opens in Hindi, with its own logo, colours and eight traditions.')}
<h2>Other things worth knowing</h2>
<ul><li><b>Traditions:</b> each tradition has an overview page (history, key texts, regulators, research councils) and lists its topics.</li><li><b>Search filters:</b> by evidence badge, tradition and source tier. Brand names of products are deliberately not searchable.</li><li><b>Voice search:</b> the microphone button on the home page (Chrome/Edge).</li><li><b>Print:</b> topic and compare pages print as clean handouts.</li><li><b>Report an issue:</b> every claim has a link that feeds the Studio's issue queue.</li><li><b>Trust and Privacy pages:</b> linked in the footer. They explain the ratings and the data kept.</li></ul>

<h1><span class="num">9</span>Content Studio and the review workflow</h1>
<p>Sign in with a staff persona (chapter 6) and open <b>Studio</b>. Its tabs are: <b>Topics</b> (all core and workspace topics with status), <b>Review queue</b> (what is waiting for your role), <b>Source register</b> (every source with tier, type, licence and reuse permission), <b>Issues</b> (reports from learners) and <b>Pipeline log</b> (AI drafting jobs).</p>
${img('14-studio-topics', 'Studio › Topics: status, kind, origin and last change for every topic.')}
<h2>From draft to published</h2>
<ol><li><b>Editor</b> edits the text, claims, sources, names and translations of a draft and watches the <b>Publish checks</b> panel.</li><li>Editor presses <b>Submit for review</b>.</li><li>Each reviewer signs in with their own persona and approves, requests changes or rejects:<ul><li><b>Evidence reviewer</b>: Strong, Moderate, Limited and Not supported claims.</li><li><b>Tradition expert</b>: Traditional use claims and classical sources.</li><li><b>Safety reviewer</b>: every Safety alert.</li><li><b>Language reviewer</b>: the Hindi translation (removes the "machine draft" label).</li></ul></li><li>The Editor presses <b>Publish</b>. Publishing is refused while any check fails, and the database refuses it too, even if someone bypasses the app.</li></ol>
${img('14b-studio-editor', 'A draft topic in the Studio: publish checks name every missing approval; reviewers sign off on the right.')}
<p>The 10 concept topics and Varmam are left as drafts so you can demonstrate this workflow live. A published claim cannot be edited in place: send the topic <b>Back to draft</b> first, so every change is reviewed.</p>
${img('14c-source-register', 'Source register: tier, type, licence and reuse permission for each of the 219 sources.')}
<h2>The six hard rules</h2>
${table(['Rule', 'Enforced by'], [
  ['1. Every published claim has at least one non-excluded source.', 'Database triggers and the publish checks'],
  ['2. Authenticity tier and evidence badge are separate; neither is computed from the other.', 'Separate columns; the tier comes from the sources'],
  ['3. Strong and Moderate need an evidence-reviewer approval; Safety alerts need a safety approval.', 'Database triggers and the publish checks'],
  ['4. No cure language ("cures", "guaranteed", "miracle", "रामबाण" ...). Traditional-use claims also may not say "treats" or "proven".', 'Linter at publish, on admin text and on AI drafts'],
  ['5. No personal doses in learner-facing text.', 'Dose linter, and the dose guard on search'],
  ['6. Serious-condition topics carry the "do not stop prescribed treatment" notice.', 'Added automatically to topic and compare pages'],
])}
<h2>Editing the core library as files</h2>
<p>The core library lives in <code>content/</code> as readable JSON (the format is described in <code>content/CONTENT_SCHEMA.md</code>). After editing, run <code>npm run content:check</code>, then <code>npm run seed -- --force</code> or <b>Reseed content</b> in the console.</p>

<h1><span class="num">10</span>AI drafting pipeline</h1>
<p>Editors can draft a new topic from live evidence in about a minute. The pipeline:</p>
<ol><li>searches <b>PubMed</b> for systematic reviews, meta-analyses, randomised trials and guidelines, plus a safety search, and fetches the abstracts;</li><li>looks up registered trials on <b>ClinicalTrials.gov</b> (as context, never as a citation);</li><li>asks <b>Claude</b> for a structured draft that must match a JSON schema, may cite only the retrieved sources, and follows the hard rules;</li><li>checks the result: unknown citations are removed, and cure or dose wording is flagged;</li><li>saves the topic as a <b>draft</b> marked <code>origin = ai_draft</code> with the model ID and a prompt hash, registers the cited sources, and logs tokens and cost in Studio › Pipeline log.</li></ol>
${note('Nothing is ever published automatically.', 'Every AI draft goes through the same review workflow as any other draft.', 'warn')}
<h2>One-time setup (only for live AI drafting)</h2>
${code(`npm install @anthropic-ai/sdk     # the only optional package
ant auth login                    # or put ANTHROPIC_API_KEY=... in .env`)}
<h2>Use</h2>
${code(`npm run pipeline:draft -- --name "Fenugreek" --scientific "Trigonella foenum-graecum" \\
    --kind herb --traditions ayurveda,unani,modern

  Drafting "Fenugreek" (herb; ayurveda, unani, modern)
  - PubMed effect: 8 usable record(s)
  - PubMed safety: 4 usable record(s)
  - ClinicalTrials.gov: 5 registered trial(s)
  - Asking claude-opus-5-5 for a draft (this can take a minute)…
  Saved draft "fenugreek": ... claim(s), ... source(s).
  Review it in the Studio: sign in as Editor, open Studio > Topics > fenugreek.`)}
${table(['Option', 'Meaning'], [
  ['<code>--workspace acme</code>', 'Save as a private topic of one workspace instead of the core library.'],
  ['<code>--query "..."</code>', 'Your own PubMed query.'],
  ['<code>--serious</code>', 'The topic touches a serious condition (adds the clinician notice).'],
  ['<code>--template</code>', 'Search the evidence but skip Claude: saves an outline with one placeholder claim per source.'],
  ['<code>--offline</code>', 'No network at all: uses matching sources already in the register.'],
  ['<code>--dry-run</code>', 'Print the draft instead of saving it.'],
])}
<p>The model is set by <code>CLAUDE_DRAFT_MODEL</code> (default <code>claude-opus-5-5</code>). Without the SDK or credentials, the command explains what to do and suggests <code>--template</code>. A draft costs a few cents to a few tens of cents depending on the number of abstracts; the exact cost is shown and logged.</p>

<h1><span class="num">11</span>Analytics, feedback, reset and debrief</h1>
${img('11-admin-analytics', 'Admin › Analytics: what this client\'s testers actually did.')}
<p>Analytics count, per workspace: active users, searches, topic views, listening minutes, lessons completed, compare views, emergency cards shown and feedback, with top topics, top searches and a daily chart. <b>Export CSV</b> downloads raw events. Nothing personal is recorded: events carry a pseudonymous user ID, never health information.</p>
<h2>Ending a trial</h2>
${table(['Action', 'Where', 'Effect'], [
  ['Export', 'Admin › Analytics / Feedback', 'CSV files for the debrief'],
  ['Reset', 'Admin › Reset, console, or <code>npm run reset -- acme</code> (<code>--all</code> for every workspace)', 'Deletes learner accounts, progress, library, notes and flashcards; restores the starting branding and private content. <b>Analytics and feedback are kept.</b>'],
  ['Extend', 'Console › +30 days', 'Moves the expiry date'],
  ['Pause', 'Console › Pause', 'The workspace shows a "paused" page until resumed'],
  ['Expiry', 'Automatic, nightly', 'The workspace closes; learner data is deleted after the grace period (default 30 days) and analytics are anonymised'],
])}

<h1><span class="num">12</span>Safety, privacy and compliance</h1>
<ul><li><b>Education, not a medical device.</b> There is no symptom input, no personal recommendation, no diagnosis and no dosing, which keeps the sandbox outside medical-device rules (FDA software guidance, EU MDR, CDSCO).</li><li><b>Emergency safety net.</b> Emergency phrases in English and Hindi (chest pain, stroke signs, suicide, overdose, breathing, bleeding, unconsciousness) stop everything and show local emergency numbers for the workspace's region. The trigger list is in <code>content/safety.json</code> and is owned by the Safety reviewer.</li><li><b>No cure claims.</b> The cure-language linter and the Traditional use badge protect against claims that advertising rules punish (Drugs and Magic Remedies Act, AYUSH advertising rules, consumer law).</li><li><b>Privacy.</b> Only a display name, an optional email for invites, and preferences are stored. No health data. Data is deleted on reset and on expiry (GDPR and India's DPDP Act 2023 principles).</li><li><b>Indigenous knowledge.</b> Tier D sources require a recorded consent ID in the database.</li><li><b>Licences.</b> Original-script quotations appear only when the source's licence register entry allows quoting (enforced by the database).</li></ul>
${note('Not legal advice.', 'Before any public or paid launch, get regulatory and legal review in each target market.', 'warn')}

<h1><span class="num">13</span>Troubleshooting</h1>
${table(['Problem', 'Fix'], [
  ['"node is not recognised" / "Node.js is not installed"', 'Install Node.js 22 LTS from nodejs.org, then open a new terminal window or re-run the start script.'],
  ['"Node.js ... is too old" or <code>Cannot find module node:sqlite</code>', 'Install Node 22.13 or newer.'],
  ['<code>EADDRINUSE</code>: port 8080 already in use', 'Another program uses the port. Set <code>PORT=8090</code> in <code>.env</code> and open http://localhost:8090/.'],
  ['The browser shows "This site can\'t be reached"', 'The sandbox is not running: check that the terminal window is still open and shows "is running".'],
  ['Narration is silent or Hindi uses an English voice', 'Install a Hindi voice (chapter 2) and choose it in Settings › Narrator voice. Chrome and Edge have the best voices.'],
  ['Subdomain address does not open', 'Use Chrome/Edge/Firefox, or use the path address <code>/w/{slug}/</code>.'],
  ['The admin code is lost', 'Create a new workspace with <code>--admin-code</code>, or reset the demo by deleting <code>data/</code> (the four demo codes return to their defaults).'],
  ['Old screens after an update', 'Reload twice, or clear site data (the offline cache keeps the previous version until the next load).'],
  ['"Too many requests"', 'Wait a minute. Raise <code>RATE_LIMIT_PER_MINUTE</code> if many people share one network address.'],
  ['AI drafting: "SDK is not installed" / "rejected the credentials"', '<code>npm install @anthropic-ai/sdk</code>; run <code>ant auth login</code> or set <code>ANTHROPIC_API_KEY</code>. Use <code>--template</code> to work without AI.'],
  ['PubMed "429"', 'PubMed rate limit; the pipeline already spaces requests. Add <code>NCBI_API_KEY</code> or retry.'],
  ['Windows SmartScreen blocks the .bat', 'More info › Run anyway, or run <code>npm start</code> in a terminal.'],
  ['Start completely fresh', 'Stop the sandbox and delete the <code>data</code> folder.'],
])}

<h1><span class="num">14</span>Limitations and what to verify</h1>
<h2>Content needs expert review before it is shown as reviewed</h2>
<ul><li>All library text was drafted with AI from cited sources and is marked <code>ai_draft</code>. The reviewer sign-offs in the seed are <b>demo personas</b>, labelled as such: replace them with real reviews.</li><li>Classical quotations (Devanagari, Chinese and others) were drafted from standard editions without access to the printed text; a tradition expert must check each quotation, transliteration and locator.</li><li>PubMed identifiers were checked when the content was written. 19 sources have no web link (classical texts, printed pharmacopoeias, some guidelines) and are marked in <code>docs/LICENCE_REGISTER.md</code>.</li><li>All Hindi text is a machine draft and needs a bilingual medical translator.</li></ul>
<h2>Differences from the build plan's production stack</h2>
${table(['Plan', 'Sandbox', 'Why'], [
  ['Next.js, Postgres with row-level security, Redis worker', 'Node with built-in SQLite; one scoping layer for all reads, covered by isolation tests', 'Runs from a zip with nothing to install'],
  ['Kokoro server-side voices', 'Browser voices (Web Speech)', 'Works offline on any device; quality depends on the device'],
  ['Email magic links', 'Persona sign-in, admin codes and invite links', 'No email setup needed for demos'],
  ['Mandarin and Spanish (optional)', 'English and Hindi only', 'The reviewed pair from the plan'],
])}
<ul><li>Staff screens (Studio, Admin, console) are in English; learner screens are fully bilingual.</li><li>Reloading the core library resets learners' progress on core learning paths.</li><li>See <code>docs/PLAN_MAPPING.md</code> for every component and hard rule.</li></ul>

<h1><span class="num">15</span>Quick reference card</h1>
${table(['', ''], [
  ['Start', 'Windows: <code>start-windows.bat</code> · Mac/Linux: <code>./start-mac-linux.sh</code> · Terminal: <code>npm start</code> · Docker: <code>docker compose up -d</code>'],
  ['Console', '<code>http://localhost:8080/</code> · passcode <code>mediwish-presenter</code> (change in <code>.env</code>)'],
  ['Workspaces', '<code>/w/mediwish/</code> · <code>/w/acme/</code> · <code>/w/ayushcollege/</code> · <code>/w/harbor/</code>'],
  ['Admin codes', '<code>mediwish-admin</code> · <code>acme-admin</code> · <code>ayush-admin</code> · <code>harbor-admin</code>'],
  ['Learners', 'One click: Curious · Student · Practitioner · Researcher'],
  ['Staff', 'Staff sign-in + presenter passcode: Editor · Evidence reviewer · Tradition expert · Safety reviewer · Language reviewer · Platform admin'],
  ['Guided demo', 'Button bottom left · <span class="kbd">N</span> next · <span class="kbd">P</span> previous · <span class="kbd">G</span> go · <span class="kbd">L</span> listen · <span class="kbd">E</span> emergency · <span class="kbd">H</span> hide'],
  ['Demo searches', '<code>jiang huang</code> · <code>हरिद्रा</code> · <code>Curcuma longa</code> · <code>I have crushing chest pain</code> · <code>how much ashwagandha should I take</code>'],
  ['New client', '<code>npm run workspace:create -- --slug x --name "X" --colors "#hex,#hex"</code>'],
  ['Reset', 'Admin › Reset · console · <code>npm run reset -- acme</code>'],
  ['Checks', '<code>npm test</code> · <code>npm run content:check</code> · <code>npm run e2e</code>'],
  ['Start fresh', 'Stop, delete <code>data/</code>, start'],
])}
<p class="small" style="margin-top:8mm">MediWish sandbox ${VERSION}. Educational demo, not medical advice. Fonts: Inter, Fraunces and Noto Sans Devanagari (SIL Open Font License).</p>
</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const tmp = path.join(DOCS, '.book.html');
fs.writeFileSync(tmp, html);
await page.goto(pathToFileURL(tmp).href, { waitUntil: 'load' });
// Re-encode screenshots as JPEG at print resolution to keep the PDF small.
await page.evaluate(async () => {
  await Promise.all([...document.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r; }))));
  for (const im of document.images) {
    if (!im.naturalWidth) continue;
    const w = Math.min(1800, im.naturalWidth);
    const c = document.createElement('canvas');
    c.width = w; c.height = Math.round(im.naturalHeight * (w / im.naturalWidth));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    im.src = c.toDataURL('image/jpeg', 0.84);
  }
  await document.fonts.ready;
});
await page.waitForTimeout(300);
await page.pdf({
  path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true,
  displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: `<div style="width:100%;font-size:7.5px;color:#7a8784;padding:0 16mm;display:flex;justify-content:space-between;font-family:Arial"><span>MediWish sandbox · Instruction book · v${VERSION}</span><span>Educational demo, not medical advice</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
});
await browser.close();
fs.unlinkSync(tmp);
console.log(`Instruction book: ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB)`);
