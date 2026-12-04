#!/usr/bin/env node
/* Dev-profile browser walk-through against the PostgreSQL dev database.
   Starts the server with config.dev.json on port 8797, signs in, opens the SAP-shaped schema in
   PostgreSQL through the SAP card (engine overridden to postgres), scans, locks the mapping, runs
   all nine areas and opens the report.
   Usage:  SMARTAUDIT_RO_PASSWORD=... node tests/e2e_dev_browser.js [shots_dir] [db_port]          */
"use strict";
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, "shots"));
const DB_PORT = process.argv[3] || "5432";
const URL = "http://127.0.0.1:8797/";
fs.mkdirSync(SHOTS, { recursive: true });
let srv, failures = 0;
const ok = (name, cond) => { console.log((cond ? "  ok   " : "  FAIL ") + name); if (!cond) failures++; };

(async () => {
  if (!process.env.SMARTAUDIT_RO_PASSWORD) throw new Error("set SMARTAUDIT_RO_PASSWORD");
  srv = spawn(process.env.PYTHON || "python3", ["start_sandbox.py", "--config", "config.dev.json", "--no-browser", "--port", "8797"],
    { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(URL)).ok) break; } catch (e) { /* starting */ } await new Promise(r => setTimeout(r, 200)); }
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  await p.goto(URL);
  await p.fill("#email", "cto@dev-hospital.example");
  await p.click("#sendcode");
  await p.waitForFunction(() => /code is \d{6}/.test(document.querySelector("#mailbody")?.textContent || ""));
  await p.fill("#code", (await p.textContent("#mailbody")).match(/code is (\d{6})/)[1]);
  await p.click("#verify");
  await p.click("#areas-continue");
  await p.waitForSelector("#conn-test");
  await p.click('button.conn[data-id="sap_s4hana"]');
  await p.selectOption("#c-engine", "postgres");
  await p.fill("#c-port", DB_PORT);
  await p.fill("#c-schema", "sap_s4hana");
  await p.fill("#c-password", process.env.SMARTAUDIT_RO_PASSWORD);
  await p.click("#conn-test");
  await p.waitForFunction(() => !document.querySelector("#conn-continue").disabled, null, { timeout: 30000 });
  ok("connected to PostgreSQL read-only (write probe refused)", (await p.textContent(".check")).includes("write refused"));
  await p.screenshot({ path: path.join(SHOTS, "dev_connector_postgres.png"), fullPage: true });
  await p.click("#conn-continue");
  await p.click("#scan-run");
  await p.waitForFunction(() => !document.querySelector("#scan-continue").disabled, null, { timeout: 60000 });
  await p.click("#scan-continue");
  await p.waitForSelector("#map-lock", { timeout: 60000 });
  await p.click("#map-lock");
  await p.click("#run-audit");
  await p.waitForSelector("#open-reports", { timeout: 120000 });
  ok("dev run reports 339 findings", /Findings\s*339/.test(await p.textContent("main")));
  await p.click("#open-reports");
  await p.waitForSelector("text=Scorecard by area");
  await p.screenshot({ path: path.join(SHOTS, "dev_report_summary.png"), fullPage: true });
  ok("no front-end errors", errs.length === 0);
  await b.close();
})().catch(e => { failures++; console.error("  FAIL", e.message.split("\n")[0]); }).finally(() => {
  if (srv) srv.kill();
  console.log(failures ? `${failures} failure(s)` : "all checks passed");
  process.exit(failures ? 1 : 0);
});
