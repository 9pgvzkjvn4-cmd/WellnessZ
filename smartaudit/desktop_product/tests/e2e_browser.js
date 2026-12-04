#!/usr/bin/env node
/* Browser walk-through, sign-in to exports, with a screenshot of each screen.
   Starts its own sandbox server on port 8799 (or uses SMARTAUDIT_URL if set).
   Usage:  node tests/e2e_browser.js [shots_dir]
   Pass 1: SAP-shaped schema, template mapping, all nine areas, every report tab and export.
   Pass 2: home-grown HIS, heuristic mapping, the CTO maps the unresolved payer code on screen. */
"use strict";
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, "shots"));
const PORT = 8799;
const URL = process.env.SMARTAUDIT_URL || `http://127.0.0.1:${PORT}/`;
fs.mkdirSync(SHOTS, { recursive: true });

let n = 0, failures = 0;
const ok = (name, cond) => { console.log((cond ? "  ok   " : "  FAIL ") + name); if (!cond) failures++; };
async function shot(page, name) { n++; await page.screenshot({ path: path.join(SHOTS, `${String(n).padStart(2, "0")}_${name}.png`), fullPage: true }); }

async function waitServer() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(URL); if (r.ok) return; } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error("server did not start");
}

async function signIn(page, email) {
  await page.goto(URL);
  await page.waitForSelector("#email");
  await page.fill("#email", email);
  await page.click("#sendcode");
  await page.waitForFunction(() => /code is \d{6}/.test(document.querySelector("#mailbody")?.textContent || ""));
  const code = (await page.textContent("#mailbody")).match(/code is (\d{6})/)[1];
  return code;
}

async function main() {
  let srv = null;
  if (!process.env.SMARTAUDIT_URL) {
    srv = spawn(process.env.PYTHON || "python3", [path.join(ROOT, "start_sandbox.py"), "--no-browser", "--port", String(PORT)], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    srv.stderr.on("data", d => process.stderr.write(d));
  }
  await waitServer();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [], expected401 = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") (/401/.test(m.text()) ? expected401 : errors).push(m.text()); });

  try {
    console.log("Pass 1: SAP S/4HANA-shaped schema");
    await page.goto(URL);
    await page.waitForSelector("#email");
    await shot(page, "signin");
    const code = await signIn(page, "cto@demo-hospital.example");
    await page.fill("#code", code);
    await shot(page, "signin_sandbox_mailbox");
    await page.click("#verify");
    await page.waitForSelector("#areas-continue");
    ok("signed in, areas screen", true);
    await shot(page, "audit_areas");
    await page.click("#areas-continue");

    await page.waitForSelector("#conn-test");
    await page.click('button.conn[data-id="sap_s4hana"]');
    await page.click("#conn-test");
    await page.waitForSelector(".check li");
    await page.waitForFunction(() => !document.querySelector("#conn-continue").disabled);
    ok("connector checklist all green", (await page.$$(".check li.bad")).length === 0);
    await shot(page, "connector");
    await page.click("#conn-continue");

    await page.waitForSelector("#scan-run");
    await page.click("#scan-run");
    await page.waitForSelector(".tiles .tile");
    await page.waitForFunction(() => !document.querySelector("#scan-continue").disabled);
    await shot(page, "scan");
    await page.click("details summary >> text=MARA");
    await shot(page, "scan_column_profiles");
    ok("patient table excluded on screen", (await page.textContent("main")).includes("excluded"));
    await page.click("#scan-continue");

    await page.waitForSelector("#map-lock", { timeout: 60000 });
    await shot(page, "mapping_overview");
    await page.click('.tabs button:has-text("item")');
    await page.waitForSelector('select[data-field="item.chargeable"]');
    ok("site customisation shown as review", (await page.textContent(".tabpanel")).includes("site customisation"));
    await shot(page, "mapping_item_review");
    await page.click('.tabs button:has-text("Code lists")');
    await shot(page, "mapping_code_lists");
    await page.click("#map-lock");

    await page.waitForSelector("#run-audit");
    await page.click("#run-audit");
    await page.waitForSelector("#open-reports", { timeout: 120000 });
    await shot(page, "run_audit");
    const runText = await page.textContent("main");
    ok("run reports 339 findings", /Findings\s*339/.test(runText));
    await page.click("#open-reports");

    await page.waitForSelector(".tabs button[data-tab=summary].on");
    await page.waitForSelector("text=Scorecard by area");
    await shot(page, "report_summary");
    await page.click(".tabs button[data-tab=findings]");
    await page.waitForSelector("tr.click");
    await shot(page, "report_findings");
    await page.click("tr.click >> nth=0");
    await page.waitForSelector("#drawer:not(.hidden)");
    await shot(page, "report_finding_drawer");
    await page.click("#drawer-close");
    await page.click(".tabs button[data-tab=adjust]");
    await page.waitForSelector(".owner");
    await shot(page, "report_adjustments");
    await page.click(".tabs button[data-tab=dq]");
    await page.waitForSelector("text=Rows per canonical table");
    await shot(page, "report_data_quality");
    await page.click(".tabs button[data-tab=activity]");
    await page.waitForSelector("text=hash chain verified");
    ok("activity log chain verified on screen", true);
    await shot(page, "report_activity");

    for (const kind of ["report.html", "findings.csv", "adjustments.csv", "evidence.json"]) {
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`a[href="/api/reports/export/${kind}"]`)]);
      const p = path.join(SHOTS, "export_" + kind);
      await dl.saveAs(p);
      ok(`export ${kind} downloaded (${fs.statSync(p).size} bytes)`, fs.statSync(p).size > 1000);
    }
    const rep = await ctx.newPage();
    await rep.goto("file://" + path.join(SHOTS, "export_report.html"));
    await shot(rep, "export_report_html");
    await rep.close();

    console.log("Pass 2: home-grown HIS, heuristic mapping, CTO maps a code");
    await page.click("#logout");
    await page.waitForSelector("#email");
    const code2 = await signIn(page, "deputy@demo-hospital.example");
    await page.fill("#code", code2);
    await page.click("#verify");
    await page.waitForSelector("#areas-continue");
    await page.click("#areas-continue");
    await page.waitForSelector("#conn-test");
    await page.click('button.conn[data-id="generic_sql"]');
    await page.selectOption("#c-database", "homegrown_his");
    await page.click("#conn-test");
    await page.waitForFunction(() => !document.querySelector("#conn-continue").disabled);
    await page.click("#conn-continue");
    await page.click("#scan-run");
    await page.waitForFunction(() => !document.querySelector("#scan-continue").disabled);
    await page.click("#scan-continue");
    await page.waitForSelector("#map-lock", { timeout: 60000 });
    ok("lock disabled while a code is unresolved", await page.$eval("#map-lock", b => b.disabled));
    await page.click('.tabs button:has-text("Code lists")');
    await page.selectOption('select[data-code="encounter.payer_class|CHAR"]', "SELF_PAY");
    await page.waitForFunction(() => !document.querySelector("#map-lock").disabled);
    await shot(page, "his_code_mapped_by_cto");
    await page.click("#map-lock");
    await page.waitForSelector("#run-audit");
    await page.click("#run-audit");
    await page.waitForSelector("#open-reports", { timeout: 120000 });
    ok("HIS run reports 339 findings", /Findings\s*339/.test(await page.textContent("main")));
    await shot(page, "his_run_audit");
  } catch (e) {
    failures++;
    console.error("  FAIL exception:", e.message);
    await shot(page, "failure").catch(() => {});
  } finally {
    ok(`no front-end errors (${expected401.length} expected 401 before sign-in)`, errors.length === 0);
    if (errors.length) console.log(errors.join("\n"));
    await browser.close();
    if (srv) srv.kill();
  }
  console.log(`\n${n} screenshots in ${SHOTS}; ${failures ? failures + " failure(s)" : "all checks passed"}`);
  process.exit(failures ? 1 : 0);
}
main();
