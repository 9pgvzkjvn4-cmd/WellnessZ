# Yoginama Sandbox: project rules

- This is a wellness product. User-facing copy never says cure, treat,
  heal or reverse. `make test` runs a copy lint that enforces this.
- Advisor answers (conditions, safety flags) never leave the browser.
  No API route may accept them. The server may store package ids only.
- Every page shows the Demo banner. No card or bank fields anywhere.
- Content is global; workspaces choose packages and branding. Every
  query for member data is scoped by workspaceId.
- Advisor rules live in src/lib/advisor as pure functions with tests.
  A Skip always wins over a Modify. Stop flags hide the plan.
- Media is served only through /api/media with a session and an
  entitlement check, with HTTP Range support.
- Run `make test` before every commit. Keep the Playwright demo
  journey passing.
- Follow the build steps in the specification in order. Finish a
  step's checks before starting the next.
