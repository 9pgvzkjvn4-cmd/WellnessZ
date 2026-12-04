# Changelog

## 1.0.0-sandbox (2026-12-04)
- Database: 23 forward-only migrations (R1 baseline recreated as S01–S04, sandbox phases S06–S19); row-level security
  on 45 tenant tables; hash-chained append-only audit; append-only loyalty ledger; sealed-bid predicate.
- API (.NET 10): identity and personas (one-time codes via Demo Inbox, staff password + TOTP, step-up), demo client
  lifecycle (create from template, invites, persona switcher, reset < 5 s, suspend, expire, delete), catalogue (GPC-style
  bricks, Open Beauty Facts + synthetic, market rules, full-text search), listings/prices/stock, cart/checkout with
  FakePsp test cards and 3-D Secure, fulfilment with pick and courier simulators, loyalty engine and simulator, returns
  policy engine, Pulse with fraud rules and threshold watcher, sealed-bid sourcing with explainable ranking and POs,
  reviews by element, marketplace offers, group buys, retail media, KPIs and brand insights with k-anonymity 20.
- Web: storefront (en/fr/de/ar/hi, RTL), back office, partner portal, platform console, invite page, Demo Inbox.
- Packaging: Dockerfile, docker-compose (SQL Server 2022 + full-text, migrator, API, optional Caddy TLS),
  Windows/IIS installer script, seed tool, release build script.
- Tests: 44 xUnit tests (37 domain, 7 database), HTTP smoke test (50 checks), Playwright walkthrough (22 screens).
