# MediTwist sandbox: build plan and status

Status legend: **Done** = built and checked here with real output in `docs/sandbox/evidence/`;
**Done (local)** = built and checked in this cloud session, still to be checked on the real host;
**Open** = needs a person, a real host or the outside network.

| Stage | Component | Status | Evidence |
|-------|-----------|--------|----------|
| S0 | Baseline and working agreement: CLAUDE.md, PLAN.md, DECISIONS.md, regression set | Done (no starter: built from scratch, see DECISIONS.md) | this file, `CLAUDE.md` |
| S1 | Sandbox runtime: Dockerfile, compose (db, dbsetup, migrate, app, proxy), SQL Server Express proven | Done (local): image built, stack up from nothing in 26 s, all six workspaces created, app non-root and read-only | `evidence/compose-up.txt`, `evidence/database-tests.txt` |
| S2 | Access and safety rails: access codes, persona choice, banner, notice, rate limit, lockout, startup guard, noindex, HSTS | Done | `evidence/integration-tests.txt`, `evidence/smoke-test.txt` (through Caddy) |
| S3 | Client workspaces: sbx schema, provisioning from templates, reset/rotate/extend/disable/expire, isolation | Done | `evidence/provision.txt`, `evidence/workspace-summary.txt`, database T06 |
| S4 | Illustrative knowledge library: 5 specialties + Cardiology 1.1.0, signed, content check, demo queries | Done; clinical review open (D7) | `evidence/verify-queries.txt`, unit tests |
| S5 | Demo-grade experience: branded, phone-friendly UI, persona switcher, en/hi/ar with RTL, tour | Done (local); screen-label translation partial (DECISIONS.md, known gaps) | `evidence/web-unit-tests.txt`, `evidence/web-e2e-tests.txt`, `screens/` |
| S6 | Configuration explorer and setup wizard with overlays | Done (local) | integration tests, screenshots |
| S7 | Pathway builder, governance, versions, restore, guideline-update merge | Done | unit + integration tests |
| S8 | Departments, role views, calculators, offline pack | Done (local) | unit tests (calculators, role views), e2e |
| S9 | Insights, audit with CSV, sample usage, guided demo page, feedback | Done (local) | integration tests, screenshots |
| S10 | Hardening, deployment and runbook | Partly: see below | `evidence/S10.md` |

## Acceptance checks still open (need the real host or a person)

| Check | What remains |
|-------|--------------|
| D7 / S4 | A named clinician reviews the packs and signs `content/packs/sandbox/REVIEW-LOG.md`. Until then every item stays "not clinically reviewed". |
| S10.1 | OWASP ZAP baseline against the real address (see `evidence/S10.md` for what ran here). |
| S10.3 | k6 at 25 virtual users for 10 minutes against the real host. |
| S10.6 | Fresh server, follow `sandbox/deploy.md` only, valid public certificate. |
| S10.7 | A teammate follows the runbook to onboard a client and reset a workspace. |
| S10.8 | R1 to R8 checked from outside the server, on a phone and a laptop. |
