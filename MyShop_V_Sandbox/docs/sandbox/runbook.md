# Sandbox runbook

All commands assume the repository root. Docker: `C="docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env"`.
Windows/IIS: the installer put everything under C:\MyShop (api, migrator, seed, data, secrets.json).

## Start / stop
- Docker: `$C up -d` (first time add `--build`) · stop: `$C stop` · status: `$C ps` (api and sqlserver must be "healthy").
- Windows: `Start-WebSite MyShopSandbox` / `Stop-WebSite MyShopSandbox`; SQL Server service MSSQLSERVER.
- Ready check: `curl -fsS http://<host>:8080/health/ready` → `{"status":"ready"}` (503 "seeding" during the first minute).

## Back up and restore
- Docker: `docker exec myshop-sandbox-sqlserver-1 /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$SQL_SA_PASSWORD" -Q "BACKUP DATABASE MyShop TO DISK='/var/opt/mssql/data/MyShop.bak' WITH INIT, COMPRESSION"`
  then `docker cp myshop-sandbox-sqlserver-1:/var/opt/mssql/data/MyShop.bak ./backups/`.
  Restore: stop api, copy the file back, `RESTORE DATABASE MyShop FROM DISK='/var/opt/mssql/data/MyShop.bak' WITH REPLACE`, start api.
- Windows: `Backup-SqlDatabase -ServerInstance . -Database MyShop -BackupFile D:\backup\MyShop.bak` (SqlServer module) or SSMS.
- Also back up the files volume (Docker volume `files`, or C:\MyShop\data) and C:\MyShop\secrets.json.
- Test a restore on a second machine before relying on it.

## Reset demo data
- One shop: platform console → Clients → Manage → Reset demo data, or the presenter's "Reset demo" button in the shop.
- All shops: `docker exec myshop-sandbox-api-1 dotnet /app/seed/MyShop.Seed.dll reset all`
  (Windows: `$env:ConnectionStrings__MyShop="<cs>"; dotnet C:\MyShop\seed\MyShop.Seed.dll reset all`).
- A reset takes 3–4 seconds per shop and touches no other shop.

## Add a client
Platform console → New demo client → code, name, market template, colour, optional logo → the invite link is shown once.
Command line: `MyShop.Seed.dll invite <code> [persona] [days]` prints a new invite link for an existing shop.
Suspend / resume / extend / delete (delete needs an authenticator step-up) are on the client's Manage panel.
Expired demos are suspended automatically and deleted after Sandbox:DeleteAfterSuspendDays (default 30).

## Rotate secrets and the TLS certificate
- Docker with the `tls` profile: Caddy renews Let's Encrypt certificates itself; to force: `$C --profile tls restart caddy`.
- IIS: import the new certificate (PFX) into LocalMachine\My, then IIS Manager → site → Bindings → https → select it,
  or `netsh http update sslcert`. Remove the old certificate after checking the site.
- JWT key: change JWT_KEY (Docker) or Jwt__Key in C:\MyShop\api\web.config / secrets.json, restart. Everyone signs in again.
- Platform password: change PLATFORM_PASSWORD and restart; the API updates the three platform accounts at start.

## If a demo hangs
1. Check the yellow ribbon is there and `/health/ready` answers. If not: `$C ps`, `$C logs --tail 100 api`.
2. A page shows an error message → read it: 423 = shop suspended (resume it), 404 = shop deleted, 403 = wrong persona.
3. Orders not moving → the simulators run every 5 s in the API; check the API log for "IntervalWorker" errors; restart api.
4. Data looks wrong after experiments → reset the shop (3–4 s).
5. Still stuck → switch to a second default shop (each is independent) and continue the script there.
6. Last resort: `$C restart api` (about 10 seconds; sessions survive because tokens are in cookies).

## Security checklist before an external demo
- PLATFORM_ALLOWED_CIDRS limited to your office/VPN; the /platform console refuses other addresses.
  Requests made from the Docker host itself arrive from the Docker gateway (inside 172.16.0.0/12), which is why that
  range is in the default list. With the TLS profile set TRUST_FORWARDED_HEADERS=true so the real client address is used.
  Remove private ranges you do not use, and keep a firewall in front of the host.
- RDP / SSH closed to the internet; SQL port bound to 127.0.0.1 (the compose file does this).
- Rotate the default secrets in .env; never reuse them for anything else.
