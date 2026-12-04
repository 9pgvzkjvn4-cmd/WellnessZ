# MyShop sandbox

A multi-tenant retail platform sandbox for client demonstrations: every shop, shopper, payment and message is test data.

- Deployment and demo guide: **docs/MyShop-Sandbox-Deployment-and-Demo-Guide.pdf**
- Quick start (Docker): `cp sandbox/.env.example sandbox/.env`, edit the CHANGE_ME values, then
  `docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env up -d --build` and open http://localhost:8080/platform
- Windows Server + IIS: `sandbox/windows/install-sandbox.ps1` with the prebuilt `release/app` folder.
- Engineering rules and commands: CLAUDE.md · decisions: docs/adr · operations: docs/sandbox/runbook.md
