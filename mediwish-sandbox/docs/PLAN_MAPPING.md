# Build plan to sandbox: what was built, and where it differs

Reference: `docs/MediWish_Sandbox_Build_Plan.pdf` (v1.0, December 2026). This package implements sections 2 to 9, section 12 and Appendix A. Section 10 (timeline, team, cost) and section 11 (risks) are planning material only.

## Components C0 to C14

| Component | Status | Where |
|---|---|---|
| C0 Foundations | Done | `package.json`, `server/config.js`, `.env.example`, `CLAUDE.md`, Docker, start scripts |
| C1 Multi-tenant core, auth, roles | Done | `server/auth.js`, `server/workspaces.js`, `scope()` in `server/content.js`. Persona, admin-code, staff and invite sign-in. |
| C2 Knowledge model and Content Studio | Done | `server/db.js` schema and triggers, `server/publish.js`, `public/js/views/studio.js` |
| C3 Ingestion and AI drafting | Done (PubMed, ClinicalTrials.gov, Claude) | `server/pipeline.js`, `cli/pipeline-draft.js`. openFDA, ICD-11 and Wikidata connectors not built. |
| C4 Demo corpus | Done | `content/`: 61 topics (50 published), 245 claims, 219 sources, 3 paths, 19 lessons |
| C5 Universal search | Done | `server/search.js`: aliases in any script, transliteration, trigram fuzzy matching, filters |
| C6 Topic page and trust framework | Done | `public/js/views/learner.js`, `public/js/components.js`. Safety first, then the two ratings and the claim drawer. |
| C7 Compare | Done | `/compare`. Safety first, then by evidence; printable. |
| C8 Onboarding, preferences, home | Done | `/onboarding`, `/settings`, home |
| C9 Narration and player | Done (browser voices) | `public/js/narrator.js`. Word highlighting, speed, transcript, lexicon. |
| C10 Paths, library, notes, flashcards | Done | `public/js/views/learn.js`, `server/fsrs.js` (FSRS-4.5) |
| C11 Concept map | Done | `/map`. Graph and accessible list view, filters. |
| C12 Safety layer | Done | `server/safety.js`, `content/safety.json`. Emergency card (EN+HI), dose guard, linters, serious-condition notice. |
| C13 Multi-client demo features | Done | Presenter console, branding, invites, analytics with CSV, feedback, guided demo, reset, expiry |
| C14 Quality and demo readiness | Done | `test/` (23 checks), `test/e2e/demo-script.mjs` (17 browser steps), screenshots, instruction book |

## Deliberate deviations from section 5 (stack)

The plan recommends a TypeScript monorepo with Next.js, Postgres with row-level security, Redis/BullMQ and a Kokoro TTS sidecar. To deliver a sandbox that unzips and runs on any laptop with no installation beyond Node.js, this package uses:

| Plan | Sandbox | Effect |
|---|---|---|
| Postgres 16 + RLS | SQLite (built into Node 22) with WAL. Tenancy enforced by one scoping function used by every read, plus API guards. Isolation is covered by tests. | Same behaviour for a demo. Move to Postgres with RLS for production. |
| Next.js + React + Tailwind | One vanilla ES-module web app (PWA) with the same design tokens | No build step. Same screens. |
| BullMQ worker | `npm run pipeline:draft` command, logged in `pipeline_jobs` (Studio > Pipeline log) | Drafting runs on demand rather than in a queue |
| Kokoro TTS (server-rendered audio) | Web Speech API in the browser | Voice quality depends on the device. Check that a Hindi voice is installed before the demo. |
| Auth.js magic links | Persona sign-in, admin codes, invite links. No email sending. | Invite links are copied and shared by the presenter. |
| Mandarin and Spanish UI (optional) | Not included. English and Hindi only. | |
| Staff screens translated | Studio, Admin and console are English only | Learner screens are fully bilingual |

## Hard rules (section 6): where each one is enforced

| Rule | Database | API / publish check | UI |
|---|---|---|---|
| 1. Source required | triggers `claim_publish_needs_source`, `claim_insert_published_needs_source`, `claim_source_delete_guard` | `checkTopic` rule1_source | Studio checks panel |
| 2. Tier and badge separate | separate columns | tier computed from sources at publish | Two chips on every claim |
| 3. Reviewer approvals | triggers `claim_publish_needs_evidence_review`, `claim_publish_needs_safety_review` | rule3/tradition/evidence approvals | Review widgets per role |
| 4. Cure-language linter | | `findCureLanguage` on topic text, claims, admin paths, AI drafts | Error shown in Studio and Admin |
| 5. No personal doses | | `findDose`, dose guard on search and voice queries | Dose guard card |
| 6. Serious-condition notice | `topics.serious_condition` | added automatically | Banner on topic and compare pages |

## Appendix A demo script

All 11 steps are in the guided demo panel (`public/js/demo.js`) and in the browser test (`npm run e2e`), which saves the screenshots used in the instruction book.
