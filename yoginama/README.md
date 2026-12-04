# Yoginama Sandbox

A multi-client demo of Yoginama: guided yoga packages, a Pathway Advisor, an episode player with chapters
and captions, a pose library, a free video library, a mock checkout, a workspace admin view and an owner
console for running demos with several prospective clients.

**Demo product, not medical advice.** Every page shows a Demo banner. No payment is ever taken.

## Quick start (Docker)

```bash
cp .env.example .env
make demo
```

Open http://localhost:3000/d/prana-studio-demo. The owner console is at http://localhost:3000/owner
(`owner@yoginama.demo` / `yoginama-owner` unless changed in `.env`).

See [docs/demo-runbook.md](docs/demo-runbook.md) for the full runbook.

## Local development

```bash
make setup     # npm ci, create the SQLite database, seed
make dev       # http://localhost:3000
make test      # type check, copy lint, unit tests, Playwright demo journey
```

## Commands

| Command | What it does |
|---|---|
| `make setup` | Install, create the database, seed |
| `make dev` | Development server |
| `make test` | Type check, copy lint, unit tests, Playwright demo journey (desktop and phone) |
| `make demo` / `make demo-down` | Start or stop with Docker Compose |
| `make reset` | Restore every workspace to its seeded state |
| `make episode SLUG=...` | Render an episode in the content studio and import it |
| `make import` | Import produced episodes (marks them Ready) |
| `make voice-models` | Download the narration voice for the studio |
| `make seed-json` | Regenerate `seed/*.json` from the specification appendices |

## Layout

```
src/app            pages and API routes (Next.js App Router)
src/lib/advisor    Pathway Advisor rules, pure functions, runs in the browser
src/lib/db         content import, workspace seed and reset
prisma/            schema (SQLite) and idempotent seed
seed/              content: packages, episodes, conditions, flags, poses, library, workspaces
media/             pose art, brand images, rendered episodes (served only via /api/media)
studio/            content studio: narration, plates, drone, render to MP4 + VTT + timeline
tests/unit         advisor, privacy, seed, copy lint, media
tests/e2e          the ten-minute client demo as a Playwright test
docs/              demo runbook
```

## Product rules

See [CLAUDE.md](CLAUDE.md). In short: copy never makes clinical claims; advisor answers stay in the browser;
stop flags hide the plan until a doctor has cleared the person; every page shows the Demo banner; no card fields.
