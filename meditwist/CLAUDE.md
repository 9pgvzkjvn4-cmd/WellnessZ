# MediTwist: working rules

Goal: the demo sandbox described in docs/sandbox/MediTwist-Sandbox-Build-Brief.pdf (stages S0 to S10).
Progress is tracked in docs/sandbox/PLAN.md; deviations from the brief are in docs/sandbox/DECISIONS.md.

## Stack
.NET 10 (ASP.NET Core minimal APIs), Dapper over Microsoft.Data.SqlClient, SQL Server 2022 (Express in the
sandbox), a small journaled migrator (database/MediTwist.DbMigrator), React 19 + TypeScript + Vite,
xUnit, Vitest, Playwright. Solution file: MediTwist.slnx. (The brief names EF Core and DbUp: the starter
was not available, so this code base was built from scratch with Dapper and its own migrator; see DECISIONS.md D-01 to D-03.)

## Layers
Domain (rules, pure C#) -> Application (use cases, authorisation, audit, SQL via Dapper) ->
Infrastructure (connections with the tenant in SESSION_CONTEXT, audit, usage hashing, pack source) ->
Api (routes and security only) -> Web (React).

## Commands
Build: dotnet build MediTwist.slnx        Unit tests: dotnet test tests/MediTwist.UnitTests
Integration tests (real API + database): sandbox/scripts/run-integration-tests.sh
Database security tests: database/tests/run-tests.sh
UI: cd src/MediTwist.Web; npm ci; npm test; npm run build; npm run e2e
Database from nothing (local container mtsql): sandbox/scripts/reset-db.sh [--sandbox]
Sign packs and regenerate the catalogue: sandbox/scripts/sign-all-packs.sh
Sandbox: ./sandbox.sh init-env | up | status | reset <ws> | rebuild | rotate <ws> | test | down

## Never
- Edit an applied migration (I0_001 to I8_082, SBX_000 to SBX_002). Add I9_09x (product) or SBX_00x (sandbox only).
- Weaken row-level security, role permissions, the ledger, the self-approval trigger, the content
  security policy, cookies, antiforgery, rate limits or pack signature checks.
- Commit secrets, access codes (sandbox/.codes), private keys (sandbox/.keys) or .env files.
- Add patient data, real people's names, numeric drug doses or copied guideline text.
- Delete or skip a test, or silence a warning, to get a green build.
- Enable DevAuth or Sandbox mode outside their environments.

## Always
- New tenant-owned table: TenantId, security policy predicates, isolation test in database/tests.
- New business rule: unit test. Safety rule: enforce in Domain and in the database.
- State change: audit event through IAuditLog.
- Clinical content: "(illustrative)" in the title, source named, REVIEW-LOG.md updated, packs re-signed.
- Evidence with real output in docs/sandbox/evidence.
- If the brief and the code disagree, the code and its tests win. Report the difference.

## Known traps
Row-level security applies to every login, sa included: admin queries set SESSION_CONTEXT first
(see sandbox/scripts/workspace-summary.sql). Ledger errors are compile-time: test them through
sp_executesql. sqlcmd needs -I (QUOTED_IDENTIFIER) for filtered indexes. No full-text search in the
Linux SQL Server image (LIKE fallback). ALTER DATABASE cannot run inside a migration. Warnings are errors.
The admin code hash contains $ signs: keep it in single quotes in sandbox/.env.
