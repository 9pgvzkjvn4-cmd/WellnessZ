#!/usr/bin/env bash
# Signs every sandbox pack and regenerates the pack catalogue script.
# The private key lives in sandbox/.keys (git-ignored). If it is missing, a new key pair is created,
# and every pack is re-signed with it, so the committed public key and catalogue change together.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
KEYS="$ROOT/sandbox/.keys"
TOOL="$ROOT/tools/MediTwist.PackTool"
dotnet run --project "$TOOL" -c Release -- keygen "$KEYS"
dotnet run --project "$TOOL" -c Release -- sign "$ROOT/content/packs/sandbox" "$KEYS/publisher-private.pem" \
  "$ROOT/content/packs/signed" "$ROOT/database/sandbox/SBX_S01_pack_catalogue.sql"
dotnet run --project "$TOOL" -c Release -- verify "$ROOT/content/packs/signed" "$ROOT/database/sandbox/SBX_S01_pack_catalogue.sql"
