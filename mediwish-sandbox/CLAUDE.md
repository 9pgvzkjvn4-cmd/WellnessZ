# MediWish sandbox

Education-only knowledge base of medical traditions. Each claim has two separate scales:
- **authenticity tier** of its source: A, B, C or D, with marketing excluded (X)
- **evidence badge**: strong, moderate, limited, traditional_use, not_supported or safety_alert

## Non-negotiables (build plan section 6)
These are enforced in the database (triggers in `server/db.js`), the API and the UI.
- A claim cannot be published without at least one non-excluded source.
- Tier and badge are separate columns. Neither is computed from the other.
- Strong and moderate need an evidence_reviewer approval. A safety_alert needs a safety approval.
- The cure-language linter must pass before publishing (`server/text.js` findCureLanguage).
- No personal dosing, diagnosis or treatment advice anywhere learner-facing (findDose, dose guard).
- Every serious-condition topic carries the "do not stop prescribed treatment" notice.
- Every query is scoped to the request's workspace: core rows plus that workspace's own rows (`scope(ctx)` in `server/content.js`). Never read another workspace's rows in a request path.
- AI output is stored with origin=ai_draft, the model ID and the prompt hash, and is never auto-published.
- Never copy text from a source whose licence register entry does not allow it (reuse_allowed).

## Conventions
- Node >= 22.13 with no npm dependencies. ES modules. node:sqlite in WAL mode.
- Public API under `/api/v1`. Every request sends the `X-MediWish: 1` header. The workspace comes from the `X-Workspace` header or `/w/{slug}/`.
- UI: vanilla ES modules in `public/js`, design tokens in `public/css/tokens.css` (teal #0F766E, saffron #F5B54A, Fraunces + Inter).
- Hindi regexes match the transliterated Latin form (`normalize()` transliterates Devanagari).
- Commands: `npm start | npm test | npm run e2e | npm run pipeline:draft | npm run workspace:create | npm run content:check`.
- Keep secrets out of the repo. Update `.env.example` when adding config.
