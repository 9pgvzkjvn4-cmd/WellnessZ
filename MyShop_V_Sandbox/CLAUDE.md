# MyShop sandbox: rules for every change

## Context
- The blueprint is docs/sandbox/MyShop-Sandbox-Blueprint.pdf (section 7 lists the phases S0–S14).
- The R1 repository (myshop-platform, tag r1-baseline) was not available when this package was built. Its baseline
  (platform, config, audit, security policy) was recreated as migrations S01–S04; sandbox phases S<n> use script
  prefix S<n+5>. See ADR-014 for every deliberate simplification against the blueprint.

## Layout
- src/MyShop.Domain           pure rules (pricing, loyalty, pulse fraud, sourcing ranking, returns, GTIN, TOTP)
- src/MyShop.Application      services per module (Auth, Demo, Catalog, Store, Listing, Sales, Fulfilment, Loyalty,
                              Returns, Pulse, Sourcing, Market, Insight, Config), ports for adapters
- src/MyShop.Infrastructure   Dapper data access, sandbox adapters (FakePsp, Demo Inbox, courier simulator,
                              rules-based AI), deterministic seeder, background workers
- src/MyShop.Api              minimal-API endpoints, JWT-in-cookie auth, CSRF header, security headers, SPA host
- src/MyShop.DbMigrator       DbUp, forward-only scripts in database/migrations
- sandbox/seed                MyShop.Seed tool (tenants, reset, invite, list)
- web/                        React + TypeScript SPA: storefront, back office, partner portal, platform console
- tests/MyShop.Tests          xUnit unit tests + database tests (MYSHOP_TEST_DB)
- tests/smoke, tests/e2e      HTTP smoke test (Python, stdlib only) and Playwright walkthrough

## Order of work inside a phase
migration -> domain -> application service -> repository -> endpoint -> UI -> tests -> docs.

## Non-negotiable
1. Every endpoint has an explicit authorization policy. Deny by default (FallbackPolicy).
2. Every service method taking a tenant id calls TenantAccess.Ensure first.
3. SQL only via Dapper parameters. Never build SQL from user input.
4. Every tenant-owned table joins the RLS policy in the SAME migration + a DatabaseSecurityTests case.
   Exceptions are listed (with the reason) in DatabaseSecurityTests.OutsidePolicy.
5. Validation lives in the Domain. Unknown JSON members are rejected.
6. Typed exceptions -> RFC 7807 problem details. No stack traces to clients.
7. Every state change writes an audit entry (audit.usp_Append, hash-chained).
8. No inline scripts or styles in the HTML shell (strict CSP); React style attributes are the only exception.
9. No secrets or personal data in logs, code, tests or seed data. Test contacts only: +999… and *.test / example.com.
10. Migrations are forward-only. Never edit a script that has been merged.
11. Sandbox-only code is behind Sandbox:Enabled and lives in *.Sandbox namespaces. The API refuses to start
    with Sandbox:Enabled=true in the Production environment.
12. Banned packages (build fails): MediatR, AutoMapper, MassTransit, FluentAssertions, Duende.*, any non-OSI licence.
13. New dependency = exact version in Directory.Packages.props (or web/package.json) + licence note in
    docs/05-quality-and-release/dependency-pins.md.

## Definition of done
- dotnet build: 0 warnings (warnings are errors). npm run build clean.
- dotnet test green with MYSHOP_TEST_DB set (database tests skip without it).
- tests/smoke/smoke.py and tests/e2e/walkthrough.cjs green against a running sandbox.
- CHANGELOG entry and a demo note in docs/sandbox/demo-notes.md; ADR when a decision was made.

## Commands
- Start (Docker):  cp sandbox/.env.example sandbox/.env  # edit
                   docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env up -d --build
- Migrate:         dotnet run --project src/MyShop.DbMigrator -- --stage all --connection "<cs>"
- Run API (dev):   ASPNETCORE_ENVIRONMENT=Development dotnet run --project src/MyShop.Api
- Web (dev):       npm --prefix web run dev   (proxies /api to :8080)
- Seed tool:       dotnet run --project sandbox/seed -- tenants|reset all|invite demo-paris owner 7|list --connection "<cs>"
- Tests:           MYSHOP_TEST_DB="<cs of a SEPARATE database, e.g. Database=MyShopTest>" dotnet test MyShop.slnx
                   (the database tests reset the platform staff password to a test value: never point them at a live sandbox)
- Smoke:           python3 tests/smoke/smoke.py http://localhost:8080 operator@platform.myshop.test '<pw>' <totp-secret>
- Walkthrough:     node tests/e2e/walkthrough.cjs http://localhost:8080 '<pw>' <totp-secret> docs/screenshots
- Release files:   scripts/build-release.sh   (release/app for Windows/IIS)
- Guide PDF:       python3 tools/build-guide.py
