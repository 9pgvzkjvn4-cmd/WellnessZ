# Decisions and deviations from the brief

The brief (docs/sandbox/MediTwist-Sandbox-Build-Brief.pdf) assumes the tested starter repository
`meditwist-platform.zip` and its nine handbooks. **Neither was available for this build.** The only
repository attached to the session was an unrelated project (WellnessZ, Java). MediTwist was therefore
built from scratch in the `meditwist/` folder, following the brief's Part B design, Part D stages and
Part E reference (data model, routes, file formats, configuration keys, personas, calculator values,
rules). Where the brief describes the starter's internals and the new code differs, the difference is
listed here.

## Owner decisions (brief section A3), as built

| Id | Decision | As built |
|----|----------|----------|
| D1 | Where the sandbox runs | Container host profile (A): `sandbox/compose.yaml` with proxy, app, SQL Server, one-shot initialisers. Windows Server profile (B) not built: its scripts were part of the missing starter. |
| D2 | Where the code lives | Branch `claude/festive-darwin-o4d0do` of the attached repository, folder `meditwist/`. Move it to its own private repository before use (it is self-contained). |
| D3 | Demo languages | English, Hindi, Arabic (RTL). |
| D4 | Specialties with content | Emergency, Cardiology, Paediatrics, Internal medicine, Intensive care. |
| D5 | Workspaces at launch | Five client workspaces + one internal rehearsal workspace (`sandbox/workspaces.json`, fictional prospects). |
| D6 | SQL Server edition | Express. All migrations and all database security tests pass on Express (ledger, temporal, columnstore and row-level security all work). |
| D7 | Clinical review | Not done: no clinician has signed `content/packs/sandbox/REVIEW-LOG.md`. Every card and pack is labelled "(illustrative)" and "not clinically reviewed". |

## Deviations

| # | Brief says | Built | Why |
|---|------------|-------|-----|
| D-01 | Infrastructure uses EF Core 10 with an RLS interceptor | Dapper over Microsoft.Data.SqlClient; SQL lives in the Application services; Infrastructure opens connections and sets `SESSION_CONTEXT(TenantId)` read-only before any statement | No starter to extend; explicit SQL keeps every statement visible for review of the row-level security design. The security property (tenant from read-only session context, enforced by the database) is the same. |
| D-02 | DbUp migrator | Small journaled runner (`database/MediTwist.DbMigrator`) with the same options (`--up-to`, `--what-if`, `--seed-dev`, `--sandbox`), journals `dbo.SchemaVersions` and `dbo.SandboxVersions` | Avoids a dependency; behaviour of the options and refusals as in the brief. |
| D-03 | Migrations I0_001 to I7_071 (19 scripts) from the starter | 12 product scripts I0_001 to I8_082 written new, plus SBX_000 to SBX_002 and the generated SBX_S01 | Starter missing. Script names keep the increment convention. |
| D-04 | `01a` (Windows) and `01b` (SQL logins) setup scripts, then `02` users | `00_create_database.sql` and `01b_logins_sql.sql` (logins, users and roles together) | Only the container route is built. |
| D-05 | `tools/sign-pack.cs` | `tools/MediTwist.PackTool` (keygen, sign, verify) and `sandbox/scripts/sign-all-packs.sh`, which regenerates `database/sandbox/SBX_S01_pack_catalogue.sql` | Signs every sandbox pack in one step and checks the content rules before signing. |
| D-06 | Configuration keys of E7 | Added `branding.displayName`, `branding.logoText`, `locale.enabledLanguages`, `tools.calculators` (I8_080) | Needed for per-workspace branding, the language switch and per-department calculators. |
| D-07 | Template format (E6) | Extended with `formularySample`, `scenario.localChanges`, `scenario.pendingChangeOn/pendingChanges`, `sampleUsageDays` | So a provisioned general-hospital workspace already shows a local variation, a change waiting for approval, a formulary and sample insights. |
| D-08 | CARDIOLOGY 1.1.0 arrives in stage S7 | In the catalogue from the start; templates install 1.0.0 | The guideline-update scene (F1 scene 6) needs it; a workspace sees it only after a superadmin installs it. |
| D-09 | Restore and merge proposals | Created as submitted change requests that go through the normal two-person approval | The same governance applies to every published change. |
| D-10 | Universal content written by a publisher | The application (as the `mt_app` login) writes universal rows with `SESSION_CONTEXT(ContentPublisher)=1`, only inside the pack importer and only after the SHA-256 and ECDSA P-256 signature checks pass | Design limit: the `mt_app` login could in principle set that flag itself. A separate publisher login for imports is the production fix (handbook-level work). |
| D-11 | Reset in under two minutes | Reset creates a new tenant from the template and suspends the old one; measured 1 to 3 seconds per workspace | Nothing is deleted (ledger, no delete permission). `./sandbox.sh full-rebuild` drops the database to clear suspended tenants (new codes for everyone). |
| D-12 | One stage per branch and pull request, owner approval between stages | All stages built in one session on one branch, as the owner asked for the whole sandbox and a zip | Review each stage's section in PLAN.md and the evidence before any client demo. |
| D-13 | k6 load test and ZAP baseline scan (S10.1, S10.3) | See docs/sandbox/evidence/S10.md for what was run here and what remains for the real host | Real host, domain and outside network were not available. |
| D-14 | Sign-in through the hospital identity provider (OIDC) | Not built; the setup wizard records the identity mode (`sandbox-access-codes` or `oidc` metadata only) | F5: hospital single sign-on is not part of the sandbox. |
| D-15 | Test client addresses | Integration tests give each test browser its own client address through a test-only startup filter | Lets the tests sign in several personas without tripping the real 5-per-minute limit; the production pipeline and limit are unchanged (and tested). |
| D-16 | Image built by `./sandbox.sh up` | `SANDBOX_NO_BUILD=1` lets `init-env` and `up` use an image built beforehand | Behind a TLS-inspecting proxy the compose build cannot reach NuGet/npm; the image is built once with the proxy CA as a build secret (sandbox/deploy.md). Used for the evidence in this delivery. |

## Security controls (S10.4)

There is no starter to compare with, so this lists each control and where it is enforced and tested.

| Control | Enforced in | Tested by |
|---------|-------------|-----------|
| Row-level security per tenant | `I1_010` policy and predicates on every tenant table; read-only `SESSION_CONTEXT` set in `Infrastructure/Database.cs` | database T01, T03, T06; integration `Workspaces_are_isolated` |
| App login cannot delete, cannot touch `sec`, append-only audit | `I0_001` denies; `audit.AuditEvent` ledger (append-only) | database T02, T04 |
| Self-approval refused twice | `ChangeRules.EnsureCanDecide` and trigger `gov.trg_Approval_NoSelfApproval` | unit `Self_approval_is_forbidden`; database T05; integration governance flow |
| Looser change needs rationale and an extra approver | `ChangeRules` and check constraint on `gov.ChangeRequest` | unit and integration tests |
| Content security policy, nosniff, frame-ancestors none, noindex | `Api/Security/SecurityHeaders.cs`, robots meta tag in `index.html` | integration `Security_headers_and_noindex_are_sent`; smoke test; ZAP baseline |
| HSTS, one year, include subdomains | `UseHsts` outside Development. ASP.NET Core leaves `localhost` out on purpose (a presenter laptop must not pin it) | integration `Hsts_is_sent_for_the_sandbox_host_name_but_not_for_localhost`; smoke test (expects it on a real domain) |
| `__Host-` cookies, HttpOnly, Secure, SameSite=Strict | `Program.cs`, `SandboxTicket.cs` | smoke test (cookie jar) |
| Antiforgery on every state change | `AntiforgeryCheck.cs` | integration `State_changes_without_antiforgery_token_are_refused`; smoke test |
| Entry rate limit 5 per minute per address, lockout after 10 failures | `Program.cs` limiter; `LockoutPolicy` | integration `Wrong_codes_get_401_and_the_sixth_attempt_in_a_minute_gets_429`; unit lockout test |
| Access codes: 60 random bits, PBKDF2-SHA256 210 000 iterations, constant-time compare, shown once | `Domain/Sandbox/AccessCodes.cs` | unit tests |
| Pack signature and checksum before import | `PackVerifier`, `KnowledgeImporter` | unit `Signed_packs_verify_and_tampering_is_detected` |
| Sandbox mode and DevAuth only in their environments | `StartupGuard`; migrator refuses `--sandbox` outside Sandbox | integration `StartupGuardTests` (6 tests, one boots the real host) |
| No numeric doses in packs | `ContentCheck` (also run by the signing tool) | unit `Every_sandbox_pack_passes_the_content_check` |

## Known gaps in the web app (honest list)

| Gap | Effect | Next step |
|-----|--------|-----------|
| Screen labels in Hindi and Arabic cover the header, navigation, access, home and the patient headings; the other screens (search filters, builder, configuration, approvals, insights, audit, setup) still show many English labels | Content (cards, pathways, patient text) is translated and right-to-left works everywhere; a Hindi/Arabic demo of the specialist screens shows English labels | Translate the remaining string keys in `src/MediTwist.Web/src/i18n/strings.ts` (machine draft, then a native reviewer) |
| The service worker cannot be tested under a self-signed certificate (browsers refuse to register it), so offline after a full reload was tested with the stored pack page, not with the service worker | The offline page and stored pack work; full-app offline after a reload depends on a trusted certificate | Check scene 6 on the real host with a public certificate (S10.8) |
| Listen uses the device's speech voice; headless browsers have none, so e2e tests use a stub | Listen is hidden on a device without a voice | Check on the presenter's phone |
| Browser tests do not drive publish of a change, the wizard's final publish, reset or rotate (integration tests do, through the API) | UI wiring of those buttons is checked by unit tests and by hand, not end to end | Add e2e cases when a disposable workspace per test run is available |
| Browser tests change data in the `rehearsal` workspace (a submitted change, a proposed merge, CARDIOLOGY 1.1.0 installed) | Rehearsal is not in its template state after an e2e run | `./sandbox.sh reset rehearsal` after running the browser tests |

## Fixes found while finishing (all covered by tests)

- Self-approval: the refusal now says "You cannot approve a change you wrote" even when the author also holds the approver role (the check runs before the role check). Domain rule and database trigger unchanged.
- Smoke test: the HSTS and cookie checks were wrong (see evidence/smoke-test.txt); the app was right.
- The pack publisher public key was not in Git (the repository root ignores `*.pem`); found by deploying from the archive, now shipped.
- Caddy: `default_sni` so clients that send no server name (Java tools such as ZAP, for `localhost`) get the certificate.
- Static files: hashed assets cached for a year, everything else `no-cache`; `robots.txt` disallows all (ZAP follow-up).
- Dockerfile: the web stage now copies the sample formulary the setup wizard bundles; the service-worker step honours `--outDir`.
