#!/usr/bin/env bash
# MediTwist sandbox operations. Run from anywhere; needs Docker with the compose plugin.
#   ./sandbox.sh init-env            create sandbox/.env with random passwords, keys and a new vendor admin code
#   ./sandbox.sh up                  build and start everything; creates the workspaces in sandbox/workspaces.json
#   ./sandbox.sh status              containers and workspaces
#   ./sandbox.sh codes               where the access codes are (they are only printed on request)
#   ./sandbox.sh reset <ws>          reset one workspace to its template (new tenant; nothing deleted)
#   ./sandbox.sh rebuild             reset every active workspace (codes unchanged; e.g. the evening before a demo)
#   ./sandbox.sh full-rebuild        drop the database and rebuild everything from Git (weekly; NEW codes for every workspace)
#   ./sandbox.sh rotate <ws>         new access code for a workspace
#   ./sandbox.sh extend <ws> <date>  new expiry date (yyyy-mm-dd)
#   ./sandbox.sh disable <ws>        refuse entry to a workspace
#   ./sandbox.sh admin-code          new vendor admin code (prints the hash line for sandbox/.env)
#   ./sandbox.sh test                smoke test through the proxy
#   ./sandbox.sh logs [service]      follow logs
#   ./sandbox.sh down                stop (data kept)   |   ./sandbox.sh destroy   stop and delete all data
# SANDBOX_NO_BUILD=1 uses an image built beforehand (e.g. behind a proxy: see sandbox/deploy.md) instead of building.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
SBX="$ROOT/sandbox"
export HOST_UID="$(id -u)" HOST_GID="$(id -g)"
DC=(docker compose --project-directory "$SBX" -f "$SBX/compose.yaml" --env-file "$SBX/.env")

need_env() { [[ -f "$SBX/.env" ]] || { echo "sandbox/.env is missing. Run ./sandbox.sh init-env first." >&2; exit 1; }; }
rand() { LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$1"; }
cli() { need_env; "${DC[@]}" run --rm --no-deps --entrypoint dotnet -e DOTNET_ENVIRONMENT=Sandbox -e MT_ROOT=/work \
          -e Sandbox__TemplatesFolder=/app/sandbox/templates -e Sandbox__SamplesFolder=/app/sandbox/samples \
          -e Sandbox__DemoQueriesFile=/app/content/DEMO-QUERIES.md -e Packs__OfflineFolder=/app/content/packs \
          migrate /app/cli/MediTwist.SandboxCli.dll "$@"; }

case "${1:-help}" in
  init-env)
    [[ -f "$SBX/.env" ]] && { echo "sandbox/.env already exists; not overwritten." >&2; exit 1; }
    mkdir -p "$SBX/.codes" && chmod 700 "$SBX/.codes"
    umask 077
    {
      echo "SANDBOX_DOMAIN=${SANDBOX_DOMAIN:-localhost}"
      echo "SANDBOX_TLS=${SANDBOX_TLS:-internal}"
      echo "SANDBOX_HTTPS_PORT=${SANDBOX_HTTPS_PORT:-443}"
      echo "SANDBOX_HTTP_PORT=${SANDBOX_HTTP_PORT:-80}"
      echo "SA_PASSWORD=Sa-$(rand 24)9a"
      echo "APP_PASSWORD=App-$(rand 24)9a"
      echo "MIGRATOR_PASSWORD=Mig-$(rand 24)9a"
      echo "INSIGHTS_USER_HASH_KEY=$(rand 48)"
      echo "DECISION_SIGNING_KEY=$(rand 48)"
      echo "SANDBOX_ADMIN_CODE_HASH="
    } > "$SBX/.env"
    echo "Created sandbox/.env (mode 600). Building the image to generate the vendor admin code..."
    [[ "${SANDBOX_NO_BUILD:-0}" == "1" ]] || SANDBOX_ADMIN_CODE_HASH=pending "${DC[@]}" build migrate
    "$0" admin-code
    ;;
  admin-code)
    need_env
    mkdir -p "$SBX/.codes"
    line="$(SANDBOX_ADMIN_CODE_HASH=pending cli admin-hash | grep '^SANDBOX_ADMIN_CODE_HASH=')"
    hash="${line#SANDBOX_ADMIN_CODE_HASH=}"
    # Single quotes: the hash contains $ signs, which compose would otherwise interpolate.
    sed -i.bak "s|^SANDBOX_ADMIN_CODE_HASH=.*|SANDBOX_ADMIN_CODE_HASH='${hash}'|" "$SBX/.env" && rm -f "$SBX/.env.bak"
    echo "New vendor admin code written to sandbox/.codes/platform.txt; its hash is in sandbox/.env."
    echo "Restart the app to use it: ./sandbox.sh up"
    ;;
  up)
    need_env
    mkdir -p "$SBX/.codes" && chmod 700 "$SBX/.codes"
    if [[ "${SANDBOX_NO_BUILD:-0}" == "1" ]]; then "${DC[@]}" up -d --no-build; else "${DC[@]}" up -d --build; fi
    echo "Waiting for the app..."
    for _ in $(seq 1 60); do
      if "${DC[@]}" exec -T proxy wget -qO- --no-check-certificate "https://localhost/health/ready" >/dev/null 2>&1; then
        source "$SBX/.env"; echo "Ready: https://${SANDBOX_DOMAIN}:${SANDBOX_HTTPS_PORT}/  (access codes: ./sandbox.sh codes)"; exit 0; fi
      sleep 5
    done
    echo "The app did not become ready; see ./sandbox.sh logs app" >&2; exit 1
    ;;
  status) need_env; "${DC[@]}" ps; cli list ;;
  codes)
    echo "Access codes are in $SBX/.codes/ (one file per workspace, readable only by you)."
    echo "Share each code with its client once, over a separate channel from the link. Never commit them."
    ls -1 "$SBX/.codes" 2>/dev/null || true
    ;;
  reset)   cli reset "${2:?workspace code}" ;;
  rebuild) cli rebuild ;;
  full-rebuild)
    need_env
    read -r -p "Drop the database and re-create every workspace with NEW access codes? Type yes: " a; [[ "$a" == "yes" ]] || exit 1
    "${DC[@]}" stop app
    "${DC[@]}" exec -T db bash -c '/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P "$MSSQL_SA_PASSWORD" -b -Q "IF DB_ID(N'"'"'MediTwist'"'"') IS NOT NULL BEGIN ALTER DATABASE MediTwist SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE MediTwist; END"'
    find "$SBX/.codes" -type f ! -name platform.txt -delete
    "$0" up
    ;;
  rotate)  cli rotate "${2:?workspace code}" ;;
  extend)  cli extend "${2:?workspace code}" "${3:?yyyy-mm-dd}" ;;
  disable) cli disable "${2:?workspace code}" ;;
  verify-queries) cli verify-queries "${2:?workspace code}" ;;
  test)
    need_env; source "$SBX/.env"
    base="https://${SANDBOX_DOMAIN}:${SANDBOX_HTTPS_PORT}"
    "$ROOT/sandbox/scripts/smoke.sh" "$base" "$SBX/.codes/$(ls "$SBX/.codes" | grep -v platform | head -1)"
    ;;
  logs)    need_env; "${DC[@]}" logs -f --tail 200 ${2:-} ;;
  down)    need_env; "${DC[@]}" down ;;
  destroy) need_env; read -r -p "Delete the database and all workspaces? Type yes: " a; [[ "$a" == "yes" ]] && "${DC[@]}" down -v ;;
  *) sed -n '2,19p' "$0" ;;
esac
