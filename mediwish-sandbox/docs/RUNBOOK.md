# MediWish sandbox: runbook

How to operate the sandbox across the client demo lifecycle in plan section 8: sales prep, live demo, trial, then debrief.

## 1. Before the first demo (one time)
1. Install Node.js 22.13 or newer, unzip the package and start it (`start-windows.bat`, `./start-mac-linux.sh` or `npm start`).
2. Copy `.env.example` to `.env`. The start scripts do this for you. Then set:
   - `PLATFORM_PASSCODE`: a new presenter passcode.
   - `PUBLIC_URL`: only if the sandbox is reachable at a public address.
   - `SECURE_COOKIES=true`: when served over HTTPS.
3. Change the four demo admin codes. Either recreate the workspaces with `--admin-code`, or treat the defaults as public and use the demo workspaces for internal rehearsal only.
4. Run `npm test` (23 checks). With Playwright installed, also run `npm run e2e` (17 browser steps of the demo script).

## 2. Sales prep: a workspace per client (about 5 minutes)
- Presenter console: open `/`, then **Create workspace**. Enter the name, slug, colours, traditions, languages, region and expiry.
- Command line: `npm run workspace:create -- --slug globex --name "Globex Care" --logo ./globex.png --colors "#7c3aed,#f59e0b" --traditions ayurveda,tcm,modern --languages en,hi --days 60`
- Sign in with the admin code the tool prints, then go to **Admin**:
  - **Branding**: upload the logo and adjust the colours.
  - **Private paths**: add one learning path in the client's own words.
  - **People**: create invite links. They expire after 30 to 90 days.
- Optional: draft a topic the client cares about with `npm run pipeline:draft`. Then review and publish it in the Studio (section 6 below).

## 3. Live demo
- Open the client's workspace and press **Guided demo**, bottom left. It walks through the 11 steps of Appendix A.
  - Keys: N next, P previous, G go, L listen, E emergency, H hide, ? help.
- The instruction book's chapter 6 has the presenter script for each step.
- Without internet, everything works from the laptop. Narration uses the browser's built-in voices: test the Hindi voice on the presenting device beforehand.

## 4. Trial
- Send the invite links. Testers use the app. The **Feedback** button stores comments with a page snapshot.
- Admin **Analytics** shows active users, searches, topic views, listening minutes, lessons, compare views and emergency cards. It can be exported to CSV.

## 5. Debrief and close
- Export analytics and feedback (CSV) from **Admin**.
- Then do one of the following:
  - **Reset** (Admin > Reset, the console, or `npm run reset -- <slug>`). This clears learner accounts and data and restores the starting settings and private content. Analytics are kept.
  - **Extend** (console: +30 days).
  - **Pause**.
- On expiry the workspace closes automatically. Learner data is purged after `EXPIRED_DATA_GRACE_DAYS` (default 30) and analytics are anonymised.

## 6. Content operations (Studio)
- **Staff sign-in**: on a workspace sign-in page, choose a staff persona and enter the presenter passcode.
- **Workflow**: a draft goes through checks, then submit, then reviews, then publish. Publishing is blocked until all of these hold:
  - every claim has a source
  - Strong and Moderate claims have an evidence-reviewer approval
  - Safety alerts have a safety approval
  - Limited and Not supported claims have an evidence-reviewer approval
  - traditional-use claims have a tradition-expert approval
  - the cure-language and dose linters pass
- **Hindi**: translations stay labelled "machine draft" until a language reviewer approves them in the Studio.
- **Issues**: "Report an issue" on any claim feeds **Studio > Issues**. The target is 5 working days; safety issues are fixed the same day.
- **Reloading the core library**: `npm run seed -- --force` or console **Reseed**. This reloads `content/` and removes AI drafts saved into the core library. Workspace drafts are kept. Lesson progress on reloaded core paths starts again.

## 7. Before showing content as reviewed (required)
The seeded library is a realistic draft, not reviewed medical content:
- **Seeded sign-offs**: reviewer sign-offs in the seed are demo personas, labelled as such. Replace them with real reviews.
- **Classical quotations**: these were drafted from memory of standard editions. A tradition expert must check every quotation, transliteration and locator against the printed edition.
- **Sources without a URL**: 19 sources in the register have no link (classical texts, printed pharmacopoeias, some guidelines) and need a manual check. They are marked in `docs/LICENCE_REGISTER.md`.
- **PubMed identifiers**: these were checked against PubMed when the content was written. Re-run the check before publishing outside the sandbox.
- **Hindi**: all Hindi text is a machine draft and needs a bilingual medical translator.

## 8. Backups and moving the sandbox
- All state is in `data/`: the database, uploads and drafts. To back up, copy the folder while the server is stopped. To start completely fresh, delete it.
- Docker keeps `data/` in the named volume `mediwish-data`.

## 9. Health and logs
- `GET /healthz` returns `{ ok: true, version }`.
- Set `LOG_REQUESTS=true` to log each request.
- The presenter console header shows how many topics are published and how many workspaces exist.
