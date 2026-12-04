# ADR-014 Simplifications against the blueprint

Status: accepted · Date: 2026-12-04

The package was built in one pass from the blueprint, without the R1 repository. These choices differ from the
blueprint and are listed so nobody mistakes them for finished items.

| Blueprint | This package | Why / follow-up |
|---|---|---|
| R1 repo as baseline | R1 tables recreated as S01–S04 | R1 not available; merge into R1 when it is |
| ASP.NET Core Identity + OpenIddict, PKCE | Own sign-in endpoints issuing HS256 JWTs in HttpOnly SameSite=Strict cookies scoped per tenant path; CSRF header | Fewer moving parts for a sandbox; replace with OpenIddict before production |
| Passkeys | Not implemented | Staff use password + TOTP; shoppers use one-time codes |
| Four front ends + Identity as separate sites | One SPA with four route areas, served by the API | ADR-011 |
| Wildcard subdomain per tenant | Path per tenant (/t/{code}/…); BaseDomain setting builds subdomain links if DNS exists | Works without wildcard DNS/TLS |
| RLS on every tenant-owned table | 45 tables under RLS; idn.User, idn.OneTimeCode, ops.Outbox, ops.DemoClient, audit.AuditLog, insight.RevenueStreamDaily, platform.Tenant filtered in code | Sign-in reads users before a tenant is known; pinned by a test so no new table can slip through |
| ML forecaster/recommender/fraud | Rules-based adapters, labelled "Rules-based in sandbox" | As the blueprint allows for the sandbox |
| ZAP, k6, axe, LCP evidence | Not run | Tools not available in the build environment; run before external demos |
| Coverage ≥ 80 % gate | 44 tests (domain + database); coverage not measured | Add coverage gate in CI |
| Back-office UI translated | Storefront in en/fr/de/ar/hi (RTL for Arabic); back office, partner and platform screens in English | Translate with the same dictionary mechanism |
| Windows installer creates SQL Server | Script checks SQL Server and full-text, installs IIS + Hosting Bundle, deploys, migrates, seeds | SQL setup media and choices vary per site; script not yet run on Windows |
