# Dev and sandbox sign-ins

> **Development and sandbox only.** These identities come from the `db/demo` migrations (V99_x), which only the `dev`, `local` and `sandbox` profiles load. Every demo user and tenant is flagged `is_demo`. The application **refuses to start with the `preprod` profile** if any demo identity is present (EnvironmentGuard, E25-04).

**Password for every demo user: `dev`**

Sign in as `username@FACILITYCODE`. Platform staff use `@PLATFORM`.

## Tenants

| Code | Name | Starting state | Use it for |
|---|---|---|---|
| `GEMS` | Gulf Emergency & Mobile Services (demo) | LIVE, verified, multi-site, multi-country | The full lifecycle with history: assets, work orders, trips, recalls, procurement, disposal, reports |
| `SAMC` | Sample Advanced Medical Centre (demo) | LIVE, verified | A second tenant to show isolation (RLS): you never see GEMS data |
| `SOLO` | Solo Street Clinic (demo) | DRAFT, unverified, no sites | Walking the 6-step setup wizard and go-live from scratch, then platform verification |

## Platform users (`@PLATFORM`)

| Sign-in | Roles | What to try |
|---|---|---|
| `platform@PLATFORM` | Operator, verifier, curator | Tenants, verification, catalogue proposals |
| `verifier@PLATFORM` | Platform verifier | Approve or reject a facility registration (`/platform/tenants`) |
| `curator@PLATFORM` | Platform curator | Device catalogue governance (`/platform/catalogue`) |

## Tenant users: one per role in GEMS and SAMC

Replace `GEMS` with `SAMC` to sign in to the second tenant.

| Sign-in | Role | Typical screens |
|---|---|---|
| `facility_admin@GEMS` | Facility administrator | Setup wizard, users, API keys, webhooks, import |
| `biomed_head@GEMS` | Head of biomedical engineering | Everything clinical-engineering, sign-off, approvals |
| `biomed_engineer@GEMS` | Biomedical engineer | Work-order sign-off, recalls |
| `biomed_technician@GEMS` | Biomedical technician | Worklist, readings, trips |
| `tech1@GEMS` … `tech4@GEMS` | Biomedical technicians | Extra technicians for scheduling and trips (SAMC has tech1, tech2) |
| `clinical_user@GEMS` | Clinical user | Report a fault, scan a QR label (least privilege: no work orders or admin) |
| `nurse_in_charge@GEMS` | Nurse in charge / ward manager | Faults, ward equipment |
| `department_head@GEMS` | Department head | Equipment requests, approvals |
| `equipment_committee@GEMS` | Equipment committee member | Request and disposal approval |
| `finance_approver@GEMS` | Finance approver | Threshold-based approvals |
| `fixed_asset_accountant@GEMS` | Fixed asset accountant | Write-off, asset values |
| `procurement_officer@GEMS` | Procurement officer | Purchase-order link, goods receipt |
| `stores_officer@GEMS` | Stores and logistics officer | Stock check, receipt |
| `quality_safety_officer@GEMS` | Quality and safety officer | Recalls, audit |
| `radiation_safety_officer@GEMS` | Radiation safety officer | Imaging equipment, disposal evidence |
| `infection_control@GEMS` | Infection prevention and control lead | Decontamination evidence |
| `lab_quality_lead@GEMS` | Laboratory quality lead | Lab equipment calibration |
| `medical_director@GEMS` | Medical director | Dashboards, approvals |
| `clinical_educator@GEMS` | Clinical educator / trainer | Training records |
| `facilities_engineer@GEMS` | Facilities / estates engineer | Locations, rooms |
| `it_security@GEMS` | IT security officer | Audit trail, API keys |
| `it_support@GEMS` | IT support analyst | Networked devices |
| `data_analyst@GEMS` | Data analyst | Reports and exports |
| `auditor@GEMS` | Auditor / inspector | Read-only audit trail, evidence export, chain verification |
| `service_vendor@GEMS` | External service vendor | Vendor-side view of work orders and service history |

The SOLO tenant has a single user, `facility_admin@SOLO`, who runs the wizard.

## REST API demo key (GEMS, read-only)

```
X-API-Key: matk_GEMSdemo_7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b
```

```bash
curl -H "X-API-Key: matk_GEMSdemo_7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b" \
     "http://localhost:8080/medassettracker/api/v1/assets?limit=5"
```

The OpenAPI UI is at `/medassettracker/swagger-ui.html`. To create a key with write access (`API_WRITE`, needed for `POST /api/v1/faults`), sign in as `facility_admin@GEMS` and open **Admin → API keys**. A new key is shown once.

## Security behaviours you will meet

- **Lockout.** 5 wrong passwords lock the account for 15 minutes. A facility administrator can unlock it at Admin → Users.
- **Rate limit.** The sign-in form allows 20 attempts per minute per IP address.
- **Session timeout.** Sessions expire after 30 idle minutes.
- **New users.** Users created by an administrator get a 16-character temporary password and must change it at first sign-in. A new password must be at least 12 characters, use 3 character classes and must not contain the user name.
