#!/bin/sh
# Runs once per "up" in the migrate container: apply migrations and sandbox scripts as the migrator
# login, then create any workspace in workspaces.json that does not exist yet (as the app login).
# New access codes are written to /work/sandbox/.codes (mounted from sandbox/.codes on the host).
set -eu
echo "init: migrating database"
MT_ENVIRONMENT=Sandbox MT_DB_CONNECTION="Server=db;Database=${MT_DB_NAME:-MediTwist};User Id=mt_migrator;Password=${MIGRATOR_PASSWORD};TrustServerCertificate=true;Encrypt=true" \
  dotnet /app/migrator/MediTwist.DbMigrator.dll --sandbox
echo "init: provisioning workspaces from workspaces.json"
DOTNET_ENVIRONMENT=Sandbox MT_ROOT=/work dotnet /app/cli/MediTwist.SandboxCli.dll provision /work/sandbox/workspaces.json
echo "init: done"
