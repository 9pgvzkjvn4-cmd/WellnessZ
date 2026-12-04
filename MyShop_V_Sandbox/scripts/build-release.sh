#!/usr/bin/env bash
# Builds release/app: framework-dependent (portable) binaries for Windows/IIS or Linux hosts without the SDK.
#   api/       MyShop.Api with the web app in wwwroot     -> needs the ASP.NET Core 10 runtime (Hosting Bundle on Windows)
#   migrator/  MyShop.DbMigrator                           -> dotnet migrator/MyShop.DbMigrator.dll
#   seed/      MyShop.Seed (list, reset, invite)           -> dotnet seed/MyShop.Seed.dll list
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf release/app
(cd web && npm ci --no-audit --no-fund && npm run build)
dotnet publish src/MyShop.Api -c Release -o release/app/api --nologo
dotnet publish src/MyShop.DbMigrator -c Release -o release/app/migrator --nologo
dotnet publish sandbox/seed -c Release -o release/app/seed --nologo
rm -rf release/app/api/wwwroot && cp -r web/dist release/app/api/wwwroot
# Development settings (local passwords) never ship.
rm -f release/app/api/appsettings.Development.json
echo "release/app ready"
