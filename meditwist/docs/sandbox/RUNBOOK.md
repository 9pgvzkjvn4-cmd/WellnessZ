# MediTwist sandbox runbook

All commands run on the sandbox host in the `meditwist` folder. Codes live only in `sandbox/.codes/`.

## 1. The day before a demo
1. `./sandbox.sh status`: every container up, the client's workspace `Active`, expiry after the demo.
2. Check the workspace's name, colour, country and languages match the client. The manifest is read only
   when a workspace is created: editing an existing entry changes nothing, and a reset re-applies the
   branding the workspace was created with. To change name or colour for a demo, set
   `branding.displayName` / `branding.primaryColour` as the superadmin in Configuration (Organisation
   layer; it lasts until the next reset); to change country or languages, add a new entry with a new code
   and disable the old one.
3. Rehearse the storyline in `rehearsal` (see the PDF guide, "Running the demo").
4. Evening before: `./sandbox.sh reset <ws>` for the client's workspace (about 2 seconds; code unchanged).
5. `./sandbox.sh test` and `./sandbox.sh verify-queries <ws>`: all PASS. (Wait a minute between two smoke runs: the last check uses up the entry limit.)

## 2. Onboarding a client
1. Add an entry to `sandbox/workspaces.json` (template `general-hospital`, `specialty-clinic` or
   `fresh-setup`; expiry two to four weeks after the demo), then `./sandbox.sh up`
   (or create it in the vendor console: sign in with the platform code, "Workspaces", "Create").
2. The new code is in `sandbox/.codes/<ws>.txt` (or shown once in the console).
3. E-mail the address `https://<domain>/`. Send the access code by a different channel (phone, SMS, chat).
4. Tell them: a demonstration with illustrative content, not for clinical use, no patient information.

## 3. After a demo
1. Vendor console, "Feedback": read their thumbs up/down and notes per tour step.
2. Either `./sandbox.sh reset <ws>` (keep using it), `./sandbox.sh disable <ws>` (end it now), or let
   it expire (entry is refused after the expiry date; `./sandbox.sh extend <ws> <date>` to prolong).

## 4. When something is wrong
1. `./sandbox.sh logs app` (or `db`, `proxy`). Errors carry a trace id that the client sees too.
2. Restart: `./sandbox.sh down && ./sandbox.sh up` (data kept).
3. One workspace is in a bad state: `./sandbox.sh reset <ws>`.
4. Still wrong: `./sandbox.sh full-rebuild` (drops the database; every workspace gets a NEW code,
   which you must send again).
5. A code may have leaked: `./sandbox.sh rotate <ws>` (the old code stops working at once).

## 5. Monthly
1. `./sandbox.sh rotate <ws>` for every long-running workspace; send the new codes.
2. `git pull && ./sandbox.sh up` to take new images and fixes; `docker image prune -f`.
3. Rerun the checks: `dotnet list package --vulnerable --include-transitive`, `npm audit --omit=dev`
   (in src/MediTwist.Web), a container scan of `meditwist-sandbox:latest`, and the ZAP baseline scan
   (`docker run --rm -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://<domain>/`).
4. `./sandbox.sh full-rebuild` if suspended tenants from many resets have piled up.
