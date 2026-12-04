# MediTwist demo sandbox

One HTTPS address, many client workspaces. Each client enters an access code and lands in its own
isolated MediTwist organisation (row-level security per tenant), with illustrative clinical content,
a setup wizard, seven-layer configuration, pathway governance with two-person approval, role views,
guideline-update merge, offline packs, insights and an append-only audit trail.

**Start here:** `docs/sandbox/MediTwist-Sandbox-Guide.pdf` (configuration, deployment, multi-client
operation and the demo storyline). Operators: `sandbox/deploy.md` and `docs/sandbox/RUNBOOK.md`.

```bash
./sandbox.sh init-env     # random secrets in sandbox/.env, vendor admin code in sandbox/.codes/
./sandbox.sh up           # build, migrate, create the workspaces in sandbox/workspaces.json
./sandbox.sh test         # smoke test
```

| Folder | Contents |
|--------|----------|
| `src/` | MediTwist.Domain, Application, Infrastructure, Api (.NET 10) and Web (React 19) |
| `database/` | setup, migrations, sandbox schema, signed pack catalogue, migrator, security tests |
| `content/packs/` | illustrative packs, review log, demo queries, signed copies and the publisher public key |
| `sandbox/` | compose, Caddyfile, templates, workspace manifest, samples, scripts |
| `tools/` | pack signing tool, sandbox CLI |
| `tests/` | unit and integration tests (browser tests live in `src/MediTwist.Web/e2e`) |
| `docs/sandbox/` | build brief, PLAN, DECISIONS, RUNBOOK, evidence, screenshots, guide |

Clinical content is illustrative and not clinically reviewed. Never enter patient information.
Rules for contributors (and for Claude Code) are in `CLAUDE.md`.
