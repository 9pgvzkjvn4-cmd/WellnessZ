# MediTwist web app (sandbox)

React 19, TypeScript, Vite and react-router. `npm run build` writes the app into
`../MediTwist.Api/wwwroot`, which the API serves (static files read from disk, SPA fallback). The
folder is git-ignored.

```
npm ci
npm test          # Vitest unit tests (API client and antiforgery, i18n and RTL, tours, charts, calculators, roles, config values, offline packs)
npm run build     # type-checks, then builds into ../MediTwist.Api/wwwroot (and generates /sw.js)
npm run e2e       # Playwright against https://localhost:5443 (build first; the API must be running)
npm run screens   # screenshots at device scale factor 2 into docs/sandbox/screens
npm run dev       # Vite dev server on :5173, proxying /api and /sandbox to MT_API (default https://localhost:5443)
```

## Rules the code follows

- Strict content security policy: no inline script or style in HTML, no eval, no CDN, no web fonts
  from elsewhere (Noto Sans Arabic and Devanagari are bundled). The workspace colour is applied with
  `style.setProperty('--brand', …)`.
- Every state-changing call sends the antiforgery token (`X-XSRF-TOKEN`); a 400 `antiforgery`
  answer refreshes the token once and retries (`src/api/client.ts`).
- Clinical content is labelled illustrative; Hindi and Arabic interface strings are machine-drafted.
- The service worker caches the app shell only, never API responses. Offline packs are verified
  against their SHA-256 and kept in IndexedDB.

## End-to-end tests and access codes

Access codes are secrets. The tests read them at run time and never print or store them:
`MT_E2E_CODE_<WORKSPACE>` (for example `MT_E2E_CODE_REHEARSAL`), `MT_E2E_CODE` (harbourview),
`MT_E2E_ADMIN_CODE` (vendor console), otherwise `sandbox/.codes/<workspace>.txt`
(`MT_E2E_CODES_DIR` overrides the folder).

Entering a workspace is rate-limited to 5 a minute per address. The global setup enters each
workspace once through the API and saves the session cookies in `e2e/.auth/` (git-ignored, reused
for up to 6 hours); every entry goes through a shared budget of 4 a minute (`e2e/support/budget.ts`).
Specs switch persona with `POST /sandbox/persona`, which needs no code.

Specs that change data use the `rehearsal` workspace. Nothing resets, rotates or disables a
workspace. `desertrose` gets a User-layer `locale.language` value when the language switch is
tested (it ends on Arabic, the workspace default).

Playwright finds its browser through `PLAYWRIGHT_BROWSERS_PATH`; without it, `/opt/pw-browsers/chromium`
(or `MT_E2E_CHROMIUM`) is used. Do not run `playwright install` in the sandbox. With a self-signed
certificate Chromium refuses to register the service worker and logs an SSL error; that is expected
in the tests.

## Layout

```
src/api        API client and response types
src/state      session (context, me, language, department, persona switching)
src/i18n       en, hi, ar strings and helpers (dir=rtl for Arabic)
src/components shell, tabs, tour overlay, Listen button, SVG bar chart, small UI pieces
src/pages      one file per screen group
src/lib        pure helpers (calculators, charts, roles, config values, offline storage, speech)
src/tour       guided tour scripts, one JSON file per persona
src/sw         service worker template (the build fills in the precache list)
e2e            Playwright specs, global setup, screenshot spec
```
