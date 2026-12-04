# Test evidence summary (4 December 2026)

| Suite | Command | Result | File |
|-------|---------|--------|------|
| Database from nothing | sandbox/scripts/reset-db.sh --sandbox | 12 product + 3 sandbox scripts applied | reset-db.txt |
| Database security tests | database/tests/run-tests.sh | T01 to T06 all PASS (RLS, denies, ledger, self-approval trigger, isolation) | database-tests.txt |
| Unit tests (.NET) | dotnet test tests/MediTwist.UnitTests | 70 passed, 0 failed | unit-tests.txt |
| Integration tests (real API + SQL Server) | sandbox/scripts/run-integration-tests.sh | 21 passed, 0 failed | integration-tests.txt |
| Web unit tests (Vitest) | npm test | 76 passed, 0 failed | web-unit-tests.txt |
| Browser tests, dev API | npm run e2e | 17 passed, 0 failed; axe: no serious or critical findings | web-e2e-tests.txt |
| Browser tests, compose stack | MT_E2E_BASE_URL=https://localhost npm run e2e | 17 passed, 0 failed | web-e2e-compose.txt |
| Demo search phrases | ./sandbox.sh verify-queries | 56 passed, 0 failed (en, hi, ar) | verify-queries.txt |
| Provisioning | sandbox CLI provision | 6 workspaces, 0.2 to 3.7 s each | provision.txt |
| Compose stack from nothing | ./sandbox.sh init-env, up | ready in 26 s; app non-root, read-only, no capabilities | compose-up.txt |
| Deploy from the archive only | git archive into an empty folder; docker build --no-cache; init-env; up | ready in 23 s; smoke 15/15; demo phrases 56/56; unit tests 70/70 | deploy-from-archive.txt |
| Smoke test through Caddy | ./sandbox.sh test | 15 passed, 0 failed | smoke-test.txt |
| ZAP baseline (S10.1) | zap-baseline.py with tests/security/zap-rules.tsv | 0 High, 0 Medium, 0 FAIL; Low and Informational reviewed | zap-baseline.txt |
| Load (S10.3) | k6, 25 users, 10 minutes | p95 34 ms, 0.00 % errors, 20 705 requests | load-test.txt |
| .NET dependencies (S10.2) | dotnet list package --vulnerable | no vulnerable packages | dotnet-vulnerable.txt |
| npm dependencies (S10.2) | npm audit --omit=dev | 0 vulnerabilities | npm-audit.txt |
| Image scan (S10.2) | trivy image | 0 High, 0 Critical; no secrets | image-scan.txt |
| Secret scan (S10.5) | gitleaks + exact search | clean for meditwist/ | secret-scan.txt |
