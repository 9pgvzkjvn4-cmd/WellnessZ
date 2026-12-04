#!/usr/bin/env bash
# Shared settings for the database scripts. Override with environment variables; never store passwords here.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DB_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
: "${PGHOST:=localhost}"
: "${PGPORT:=5432}"
: "${MAT_DB_NAME:=medassettracker}"
: "${PG_SUPERUSER:=postgres}"
export PGHOST PGPORT
need() { command -v "$1" >/dev/null 2>&1 || { echo "ERROR: '$1' not found in PATH" >&2; exit 2; }; }
need_var() { [ -n "${!1:-}" ] || { echo "ERROR: environment variable $1 must be set" >&2; exit 2; }; }
