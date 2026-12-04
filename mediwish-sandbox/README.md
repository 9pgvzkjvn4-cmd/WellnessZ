# MediWish sandbox

A demo-ready, multi-client sandbox of **MediWish**: an education-only library of twelve medical traditions in which every claim carries two separate ratings, the **authenticity tier** of its source (A to D) and an **evidence badge** (Strong, Moderate, Limited, Traditional use, Not supported, Safety alert).

Each prospective client gets its own branded workspace (logo, colours, traditions, languages, private learning paths, analytics and a reset button). All of them read one shared, reviewed core library.

> Educational demo, not medical advice. The sandbox takes no personal health data and never gives doses, diagnoses or cure claims.

**Full instructions:** `docs/MediWish_Sandbox_Instruction_Book.pdf`. It covers installation, configuration, the guided client demo and troubleshooting.

## Start in one minute

You need **Node.js 22.13 or newer** (https://nodejs.org). Nothing else needs installing: the app has no npm dependencies.

| System | Start |
|---|---|
| Windows | Double-click `start-windows.bat` |
| macOS / Linux | Double-click or run `./start-mac-linux.sh` |
| Any terminal | `npm start` |
| Docker | `docker compose up -d` |

Then open **http://localhost:8080/**. This is the presenter console, and its passcode is `mediwish-presenter`.

| Demo workspace | Address | Admin code |
|---|---|---|
| MediWish Showcase | http://localhost:8080/w/mediwish/ | `mediwish-admin` |
| Acme Health (hospital) | http://localhost:8080/w/acme/ | `acme-admin` |
| Demo AYUSH College (Hindi first) | http://localhost:8080/w/ayushcollege/ | `ayush-admin` |
| Harbor Wellness (insurer, UK) | http://localhost:8080/w/harbor/ | `harbor-admin` |

Learners sign in with one click as a persona: Curious, Student, Practitioner or Researcher. Staff personas (Editor, Evidence reviewer, Tradition expert, Safety reviewer, Language reviewer, Platform admin) use the presenter passcode.

**Change the passcode and admin codes before any shared demo** (see `.env.example` and `npm run workspace:create`).

## Commands

| Command | What it does |
|---|---|
| `npm start` | Run the sandbox. On the first start it loads the library and creates the demo workspaces. |
| `npm run workspace:create -- --slug globex --name "Globex Care" --colors "#7c3aed,#f59e0b"` | Create a client workspace. It prints the address and admin code. |
| `npm run workspace:list` | List workspaces with their addresses, status and expiry. |
| `npm run reset -- acme` / `npm run reset -- --all` | Reset a workspace to its starting state. Analytics are kept. |
| `npm run seed -- --force` | Reload the core library from `content/`. |
| `npm run content:check` | Check every topic in `content/` against the six hard rules. |
| `npm run pipeline:draft -- --name Fenugreek --kind herb --traditions ayurveda,modern` | Draft a new topic from PubMed and ClinicalTrials.gov with Claude. It is saved as a draft for review. |
| `npm test` | Unit and API tests (tenancy, hard rules, safety net in English and Hindi, search, FSRS, pipeline). |
| `npm run e2e` | Runs the five-minute demo script in a real browser and saves screenshots. Needs Playwright. |
| `npm run book` | Rebuild the PDF instruction book from the screenshots. Needs Playwright. |

## Folders

```
server/    Node HTTP server, SQLite database (node:sqlite), API, rules, search, pipeline
public/    The web app (installable PWA, works offline for downloaded lessons)
content/   Core library: 61 topics, 219 sources, 3 learning paths, safety triggers, workspaces
cli/       Command-line tools listed above
test/      Unit/API tests and the browser demo script (test/e2e)
docs/      Instruction book, runbook, licence register, plan mapping, the build plan
data/      Created at first start: database, uploads, AI drafts (not in the zip; safe to delete to start over)
```

## Content status

50 of the 61 topics are published. The 10 concept topics and Varmam stay as drafts so the Studio review workflow has real work to show.

All content was drafted with AI from cited sources and is marked `ai_draft`. Reviewer sign-offs in the seed are **demo personas**. Hindi text is a labelled machine draft.

Before showing the library as reviewed content, have qualified experts review it. `docs/RUNBOOK.md` and `docs/LICENCE_REGISTER.md` list what to check.
