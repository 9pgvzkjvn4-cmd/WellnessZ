# Backlog coverage: release 1.0.0 (dev build)

Source: *MedAssetTracker_Product_Backlog.xlsx* (pack v1.0). Every backlog item is listed with its status in this build.

| Status | Meaning |
|---|---|
| **Built** | Implemented and exercised by the automated checks (smoke, flows, verify scripts or tests) |
| **Partial** | Usable core is present; the stated gap is noted |
| **Not built** | Not in this build |
| **Outside build** | Not a code deliverable: independent testing, governance gates, or process work |

## Summary

| Status | Items |
|---|---|
| Built | 100 |
| Partial | 28 |
| Not built | 24 |
| Outside build | 26 |
| **Total** | **178** |

**Main gaps** (all Partial or Not built items are listed below):

- SSO (Keycloak / AD / Entra OIDC), MFA, break-glass account, and production hosting (E26).
- An installable offline PWA. Field trips use a downloadable JSON work pack with conflict-aware sync instead.
- S3 / object storage and malware scanning of uploads. Documents are stored on the file system with SHA-256.
- Saved views, role-change impact analysis, bulk site import, room QR labels, GS1 UDI parsing.
- Vendor-visit screens, recall feed adapters, an authority lookup adapter, tenant export/import, licence keys.
- CI pipeline, quality gates, promotion gate, Helm chart, Windows installer.
- Independent penetration and load testing (E22 / E23): plan these against this build.

## E01 · Engineering platform and MacBook dev environment

Built: 5 · Partial: 2 · Not built: 2

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E01-01 | Repository, branching and pull-request conventions | Must | Partial | Git branch workflow; no PR templates or branch protection configured |
| E01-02 | MacBook Pro bootstrap script | Must | Partial | Docker quick start and native install documented (DEPLOYMENT_GUIDE §2–3); no separate MacBook bootstrap script |
| E01-03 | Spring Boot 3.5 WAR skeleton | Must | Built | Spring Boot 3.5 WAR, Java 21, Tomcat 10.1, context /medassettracker |
| E01-05 | Local container stack | Must | Built | deploy/docker-compose.yml: Percona 17 + Tomcat app + Mailpit |
| E01-04 | Portable CI pipeline | Must | Not built | No CI pipeline definition in this pack |
| E01-06 | Code quality gates | Should | Not built | No static analysis / coverage gates configured |
| E01-07 | Environment configuration model | Must | Built | Profiles local/dev/sandbox/preprod; secrets only from environment |
| E01-08 | UI shell and component library | Must | Built | Thymeleaf + Bootstrap 5 layout, LTR/RTL, navigation by permission |
| E01-09 | Wizard framework | Must | Built | wizard_step_state; /setup steps 1–6 with readiness checks |

## E02 · Database foundation (schema stage S0)

Built: 7 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E02-01 | Percona PostgreSQL 17 install for dev and Linux | Must | Built | Container stack plus Linux install steps (guide §4.1) |
| E02-02 | Flyway conventions and migration layout | Must | Built | V<major>_<minor>__name; demo data isolated in db/demo (V99_x) |
| E02-03 | Least-privilege database roles | Must | Built | mat_owner / mat_app / mat_reporting / mat_auditor |
| E02-04 | Encryption at rest and in transit | Must | Partial | pg_tde tde_heap default with a file keyring and a TLS config template; Vault/KMIP keyring not set up |
| E02-06 | Tenant session context functions | Must | Built | mat.set_tenant / set_actor / set_platform / clear_context |
| E02-05 | Database auditing | Must | Built | pgaudit (DDL, role) plus hash-chained application audit |
| E02-07 | S0 verify script | Must | Built | database/verify/S0_verify.sql via db-verify.sh |
| E02-08 | Backup and restore baseline | Must | Built | db-backup.sh / db-restore.sh; drill tested: restore, then verify ALL PASSED |

## E03 · Identity and access (database-managed users)

Built: 6 · Partial: 2

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E03-01 | User store and migration V0_1 | Must | Built | mat.app_user, BCrypt cost 12, create_user / set_password_hash |
| E03-02 | Form sign-in, session and lockout | Must | Built | Form sign-in user@FACILITY, 5-attempt lockout for 15 min, 30-min idle timeout |
| E03-03 | Permission model | Must | Built | 40 permissions mapped to roles; @PreAuthorize on every screen |
| E03-04 | Authentication provider abstraction | Must | Partial | DbAuthenticationProvider behind the Spring AuthenticationProvider interface; no second provider yet |
| E03-07 | Security headers and login rate limit | Must | Built | CSP, frame and nosniff headers, HSTS in preprod and sandbox; 20 sign-ins per minute per IP |
| E03-05 | User administration screens | Must | Built | Admin → Users: create (temporary password), edit, reset, unlock, roles and sites |
| E03-06 | Platform operator and break-glass account | Should | Partial | Platform operator, verifier and curator roles plus db-create-platform-admin.sh; no break-glass account |
| E03-08 | Demo users per role (dev and sandbox only) | Must | Built | One demo user per role in GEMS and SAMC, flagged is_demo; preprod guard refuses demo data |

## E04 · Multi-tenancy core

Built: 6

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E04-01 | Tenant entity and lifecycle | Must | Built | Tenant states DRAFT → CONFIGURING → LIVE → SUSPENDED…, enforced by trigger |
| E04-02 | Row-level security on every tenant table | Must | Built | RLS on every tenant table (S1 verify check); tested with Testcontainers |
| E04-03 | Tenant-aware data source | Must | Built | TenantContextDataSource sets and clears context per connection checkout |
| E04-04 | Hash-chained audit trail | Must | Built | audit_event hash chain per tenant; verify_audit_chain(); /audit/verify |
| E04-06 | Shared reference data model | Must | Built | Shared reference tables (country, authority, catalogue) readable by all tenants |
| E04-05 | Tenant provisioning | Must | Built | Platform → Tenants: create tenant, profile and first facility admin |

## E05 · Wizard 1: facility identity and local authority registration

Built: 5 · Not built: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E05-01 | Registration authority model | Must | Built | registration_authority with format regex and verification mode |
| E05-02 | Seed authorities for launch countries | Must | Built | 262 authorities, including a generic entry per country |
| E05-03 | Wizard step 1: facility identity | Must | Built | Wizard step 1: identity, licence and reminder |
| E05-04 | Registration certificate upload and verification | Must | Built | Certificate uploaded as a TENANT document; platform verifier approves or rejects |
| E05-05 | Authority lookup adapter interface | Could | Not built | No online authority lookup adapter |
| E05-06 | Unique registration enforcement | Must | Built | UNIQUE(country, authority, registration_no) plus format validation |

## E06 · Wizard 2: clinical sites in one or many countries

Built: 4 · Not built: 2

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E06-01 | Location hierarchy model | Must | Built | region → site → building → floor → room |
| E06-02 | Per-site settings | Must | Built | Per-site time zone, currency and languages from country defaults |
| E06-05 | Room QR labels | Should | Not built | QR labels for assets only |
| E06-03 | Wizard step 2: select sites across countries | Must | Built | Wizard step 2: sites in several countries, rooms |
| E06-04 | Bulk site and location import | Must | Not built | Bulk CSV import exists for equipment only, not for sites and locations |
| E06-06 | Site-scoped access | Must | Built | User site grants enforced in RLS (all_sites or site list) |

## E07 · Wizard 3: universal clinical roles, RACI and separation of duties

Built: 5 · Not built: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E07-01 | Curate universal role library (24 templates) | Must | Built | 27 universal role templates (24 required, plus platform roles) |
| E07-02 | Role template data model | Must | Built | role_template, role_template_permission, tenant_role versions |
| E07-03 | Lifecycle activities and RACI matrix | Must | Built | Lifecycle activities × roles RACI defaults (68), adopted per tenant |
| E07-04 | Separation-of-duties engine | Must | Built | 11 SoD rules; enforced at work-order sign-off and approvals |
| E07-05 | Wizard step 3: select and reconfigure roles | Must | Built | Wizard step 3: enable roles, adjust SoD, RACI gap check |
| E07-06 | Role change impact analysis | Should | Not built | No impact analysis before role changes |

## E08 · Wizard 4: global device catalogue and maintenance cycles

Built: 7

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E08-01 | Nomenclature decision | Must | Built | Neutral codes with GMDN-style naming |
| E08-02 | Catalogue data model | Must | Built | device_type, maintenance_template, checklist_template |
| E08-03 | Seed catalogue part 1: acute care | Must | Built | Part of the 397-type catalogue |
| E08-05 | Risk-based maintenance scoring | Must | Built | Fennigkoh-Smith style risk score (generated column) with tenant override |
| E08-04 | Seed catalogue part 2: outpatient and specialist | Must | Built | Part of the 397-type catalogue |
| E08-06 | Wizard step 4: choose capabilities and devices | Must | Built | Wizard step 4: capabilities and device types |
| E08-07 | Catalogue governance | Should | Built | Tenant proposals; curator approves or rejects (/platform/catalogue) |

## E09 · Wizard 5: lifecycle tabs and field rules

Built: 3 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E09-01 | Tab and field metadata model | Must | Built | lifecycle_tab, tab_field, tenant_tab |
| E09-02 | Field rules engine | Must | Built | field_rule (required / hidden by condition) applied by FieldService |
| E09-03 | Typed custom fields | Should | Partial | custom_field_def rendered and validated; no admin screen to define new fields |
| E09-04 | Wizard step 5: configure tabs | Must | Built | Wizard step 5: enable and reorder tabs |

## E10 · Asset register, labels and scanning

Built: 5 · Partial: 2

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E10-01 | Asset record with 11 tabs | Must | Built | Asset detail with 11 lifecycle tabs |
| E10-02 | QR and UDI labels | Must | Partial | QR labels (PNG, printable sheet with print log); no GS1 UDI parsing or printing |
| E10-04 | Move and transfer with custody chain | Must | Built | Move request → approval → custody chain |
| E10-05 | Schedule generator | Must | Built | Schedules generated from templates at go-live and nightly |
| E10-07 | Asset status model | Must | Built | 7 statuses, 24 allowed transitions, reason required (trigger) |
| E10-03 | Mobile web scan | Must | Built | /scan: phone camera or manual tag entry |
| E10-06 | Lists, search and saved views | Must | Partial | Filtered lists, search and Excel export; no saved views |

## E11 · Wizard 6: review, equipment import and go-live

Built: 3 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E11-01 | Equipment import matched to catalogue | Must | Built | CSV import with trigram matching to the catalogue, confirm, commit |
| E11-02 | Configuration readiness checks | Must | Built | Go-live readiness checklist in wizard step 6 |
| E11-03 | Go-live | Must | Built | Go-live: config snapshot, golive_job, schedules, tenant LIVE |
| E11-04 | Reconfiguration after go-live | Must | Partial | Wizard reachable after go-live and config_version kept; no diff/approval flow |

## E12 · Documents, certificates and notifications

Built: 3

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E12-03 | Notification service | Must | Built | In-app and e-mail notifications, preferences, mail job (verified with Mailpit) |
| E12-01 | Document store | Must | Built | Versioned documents with SHA-256 on the file system; no S3, no malware scan |
| E12-02 | Document types and expiry tracking | Must | Built | 17 document types, expiry tracking, reminders |

## E13 · Work orders: PM, calibration, safety checks, repair, sign-off

Built: 6 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E13-01 | Work order model | Must | Built | PM, calibration, safety, corrective, acceptance; versioned |
| E13-02 | Checklists incl. IEC 62353 electrical safety | Must | Built | 112 checklists / 396 items incl. IEC 62353 limits |
| E13-05 | Fault reporting by clinical users | Must | Built | Fault report by clinical users → corrective WO; also via API |
| E13-06 | Vendor service visits and contracts | Should | Partial | Vendors and service contracts in data and on the asset; no vendor-visit screens |
| E13-03 | Technician worklist and execution | Must | Built | Worklist, start, readings, parts, complete |
| E13-04 | Sign-off with separation of duties | Must | Built | Sign-off by a different person; signed work orders immutable (trigger) |
| E13-07 | Calibration certificates and test-equipment traceability | Must | Built | Test equipment on readings, calibration-due reminders |

## E14 · Field trips and offline work

Built: 2 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E14-01 | Field trip planning | Must | Built | Trips with work orders due in the window |
| E14-02 | Offline work list (PWA) | Must | Partial | Downloadable JSON work pack; no installable PWA / service worker |
| E14-03 | Sync and conflict resolution | Must | Built | Version-checked sync; conflicts queued for decision |

## E15 · Recalls and field safety notices

Built: 3 · Not built: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E15-01 | Recall and field safety notice register | Must | Built | Recall / FSN register |
| E15-02 | Affected asset matching | Must | Built | Matching by device type, manufacturer, model, serial range |
| E15-03 | Recall actions and closure | Must | Built | Actions, done and verify, closure |
| E15-04 | Recall feed adapters | Could | Not built | No external recall feed adapters |

## E16 · Procurement, stock check and acceptance

Built: 5

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E16-01 | Needs and replacement requests | Must | Built | Equipment requests (new / replacement) |
| E16-02 | Stock check before purchase | Must | Built | Stock check step before approval |
| E16-03 | Approval workflow with thresholds | Must | Built | Approval chain from 12 threshold defaults |
| E16-04 | ERP-neutral purchase order link | Should | Built | PO reference link (ERP-neutral) |
| E16-05 | Goods receipt, acceptance and commissioning | Must | Built | Goods receipt, acceptance WO, asset commissioning |

## E17 · Controlled disposal

Built: 3

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E17-01 | Decommission request and approval | Must | Built | Disposal request and approval |
| E17-03 | Write-off and archive | Must | Built | Write-off, archived asset status |
| E17-02 | Data sanitisation and environmental evidence | Must | Built | Sanitisation and environmental evidence documents |

## E18 · Insight: dashboards and replacement planning

Built: 4

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E18-03 | Reporting views for open-source BI | Should | Built | rpt_* views for mat_reporting |
| E18-01 | Network compliance dashboard | Must | Built | Compliance dashboard and CSV |
| E18-04 | Heatmaps | Should | Built | Site × category heatmap |
| E18-02 | Replacement planning | Must | Built | Replacement planning (age, risk, cost) and Excel export |

## E19 · Evidence pack, audit proof and REST API

Built: 3 · Partial: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E19-02 | Audit-chain proof report | Must | Built | Chain verification screen and SQL function |
| E19-01 | Inspection evidence pack | Must | Partial | Audit-evidence CSV and compliance export; no single bundled inspection pack (PDF/ZIP) |
| E19-03 | REST API v1 with OpenAPI and API keys | Must | Built | /api/v1 with OpenAPI, X-API-Key (hashed), keyset paging |
| E19-04 | Outbox and webhooks | Should | Built | Outbox → HMAC-signed webhooks, retries, DEAD after 8 attempts |

## E20 · Internationalisation and accessibility

Built: 2 · Partial: 3

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E20-01 | Internationalisation framework | Must | Built | Message bundles, per-user and per-tenant locale |
| E20-05 | Locale formats | Must | Partial | Per-site time zone and currency; date formats fixed to ISO |
| E20-03 | Language pack process | Should | Partial | Unit test enforces identical keys in EN and AR; no translator workflow |
| E20-04 | Accessibility WCAG 2.2 AA | Should | Partial | Semantic Bootstrap markup and labels; no formal WCAG audit |
| E20-02 | Arabic translation and RTL QA | Must | Built | Complete Arabic bundle and RTL layout; native-speaker review still recommended |

## E21 · Quality engineering and stage verification

Built: 7 · Partial: 5

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E21-01 | Test strategy and synthetic tenants | Must | Built | Synthetic tenants GEMS / SAMC / SOLO |
| E21-02 | Integration test harness (Testcontainers) | Must | Built | DatabaseIsolationContainerTest (Percona 17) |
| E21-03 | End-to-end UI harness (Playwright) | Must | Partial | HTTP end-to-end suite (flows.py, 48 checks) instead of Playwright browser tests |
| E21-12 | Pre-prod smoke and deployment verification | Must | Built | tests/smoke.py plus health and verify steps in the guide |
| E21-04 | S1 verify script | Must | Built | S1_verify.sql |
| E21-05 | Stage 1 regression and system test | Must | Partial | Automated smoke (90) and flows (48); no formal test report |
| E21-08 | S3 verify script | Must | Built | S3_verify.sql |
| E21-06 | S2 verify script | Must | Built | S2_verify.sql |
| E21-09 | Stage 3 regression | Must | Partial | Covered by smoke and flows |
| E21-07 | Stage 2 regression | Must | Partial | Covered by smoke and flows |
| E21-10 | S4 verify script | Must | Built | S4_verify.sql |
| E21-11 | Stage 4 regression and full UAT | Must | Partial | Automated suites only; UAT is a client activity |

## E22 · Penetration testing per role (independent)

Outside build: 8

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E22-01 | Rules of engagement and authorisation | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-02 | Adapt pen-test suites to v3 | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-03 | Stage 1 pen test (dev) | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-08 | Remediation tracking and retest | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-05 | Stage 3 pen test (dev) | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-04 | Stage 2 pen test (dev) | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-06 | Stage 4 pen test (dev) incl. API | Must | Outside build | Independent penetration testing: performed by a separate team against this build |
| E22-07 | Pre-prod full pen test | Must | Outside build | Independent penetration testing: performed by a separate team against this build |

## E23 · Load testing (independent)

Partial: 1 · Outside build: 7

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E23-01 | Workload model by tenant size | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-02 | Adapt k6 journeys to v3 | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-03 | Stage 1 load test (dev) | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-08 | Database performance tuning | Should | Partial | Indexes for RLS predicates and lists; no load-driven tuning |
| E23-05 | Stage 3 load test (dev) | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-04 | Stage 2 load test (dev) | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-06 | Stage 4 load test (dev) | Must | Outside build | Independent load testing: performed by a separate team against this build |
| E23-07 | Pre-prod load, stress and soak | Must | Outside build | Independent load testing: performed by a separate team against this build |

## E24 · Release and promotion to pre-prod (Windows Server app, Linux DB)

Built: 3 · Partial: 2 · Not built: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E24-01 | Versioning and artefact repository | Must | Partial | VERSION, BUILD_COMMIT and SHA256SUMS in the zip; no artefact repository |
| E24-03 | Pre-prod Windows Server application host | Must | Partial | Windows Server Tomcat steps and setenv.bat documented; not executed on Windows in this build |
| E24-02 | Pre-prod Linux database server | Must | Built | Install steps, postgresql/pg_hba pre-prod templates, scripts |
| E24-04 | Scripted deployment and migration | Must | Built | db-migrate.sh (migrate-only mode), then deploy the WAR |
| E24-06 | Rollback and restore drill | Must | Built | Rollback = db-restore.sh plus previous WAR; drill tested |
| E24-05 | Automated promotion gate | Must | Not built | No automated promotion gate |

## E25 · Sandbox and client demos

Built: 2 · Partial: 1 · Not built: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E25-01 | Sandbox environment | Must | Built | sandbox profile (demo data, passwords from environment) |
| E25-02 | Configuration-first demo script | Must | Partial | Role-by-role demo pointers in DEV_USERS.md; no scripted demo narrative |
| E25-04 | Feedback capture and triage | Should | Not built |  |
| E25-03 | Full-lifecycle demo dataset | Must | Built | 1,955 assets, ~6,400 WOs, faults, recalls, contracts, documents |

## E26 · Production readiness: AD integration and ring-fenced hosting

Partial: 1 · Not built: 10

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E26-09 | Data protection and residency mapping | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-01 | Keycloak and AD/Entra federation design | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-02 | OIDC sign-in profile | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-03 | MFA and privileged access | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-04 | Ring-fenced reference architecture | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-05 | Secrets and key management | Must | Partial | Secrets only via environment; vault integration documented, not built |
| E26-06 | Observability and SIEM | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-07 | High availability, backup and DR | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-08 | Hardening to CIS benchmarks | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-10 | Production cutover runbook | Must | Not built | Production phase (after the client decides the hosting model) |
| E26-11 | Production-readiness pen and load verification | Must | Not built | Production phase (after the client decides the hosting model) |

## E27 · Distribution, portability and self-hosting

Built: 1 · Partial: 1 · Not built: 4

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E27-01 | Container images and self-host compose/Helm | Must | Partial | Dockerfile and Compose; no Helm chart |
| E27-02 | Windows Server installer | Must | Not built | Manual Tomcat service install documented instead |
| E27-04 | Licence keys for self-hosted edition | Could | Not built |  |
| E27-05 | Open-source licence compliance | Must | Not built | No third-party licence report generated |
| E27-03 | Tenant export and import (portability) | Must | Not built |  |
| E27-06 | Installation and operations guide | Must | Built | docs/DEPLOYMENT_GUIDE.md |

## E28 · Documentation and training

Partial: 2 · Not built: 1 · Outside build: 1

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| E28-04 | Handbook and backlog alignment | Must | Outside build | Process activity |
| E28-02 | Administrator guide (configuration wizard) | Must | Partial | Wizard covered in DEPLOYMENT_GUIDE and DEV_USERS; no separate administrator guide |
| E28-03 | API developer portal | Should | Partial | Swagger UI at /swagger-ui.html; no developer portal |
| E28-01 | Role user guides v3 | Should | Not built |  |

## GATE · Gates and milestones

Outside build: 10

| ID | Item | Priority | Status | Notes |
|---|---|---|---|---|
| G0 | Gate G0: Stage 0 exit (dev) | Must | Outside build | Gate / milestone: project governance |
| G1 | Gate G1: Stage 1 promoted dev -> pre-prod | Must | Outside build | Gate / milestone: project governance |
| SBX1 | Sandbox demo 1: configuration-first | Must | Outside build | Gate / milestone: project governance |
| G2 | Gate G2: Stage 2 promoted dev -> pre-prod | Must | Outside build | Gate / milestone: project governance |
| G3 | Gate G3: Stage 3 promoted dev -> pre-prod | Must | Outside build | Gate / milestone: project governance |
| G4 | Gate G4: Stage 4 promoted dev -> pre-prod | Must | Outside build | Gate / milestone: project governance |
| G4P | Gate G4P: pre-prod qualified (full pen, load, soak) | Must | Outside build | Gate / milestone: project governance |
| SBX2 | Sandbox demo 2: full lifecycle and production decision input | Must | Outside build | Gate / milestone: project governance |
| DEC | Client decision on production hosting model | Must | Outside build | Gate / milestone: project governance |
| G5 | Gate G5: production ready | Must | Outside build | Gate / milestone: project governance |

