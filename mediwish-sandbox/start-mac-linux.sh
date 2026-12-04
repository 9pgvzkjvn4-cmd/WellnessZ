#!/usr/bin/env bash
# MediWish sandbox: one-click start for macOS and Linux. Needs Node.js 22.13 or newer (https://nodejs.org).
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and run this again."; exit 1
fi
MAJOR=$(node -p "process.versions.node.split('.')[0]"); MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$MAJOR" -lt 22 ] || { [ "$MAJOR" -eq 22 ] && [ "$MINOR" -lt 13 ]; }; then
  echo "Node.js $(node -v) is too old. Install version 22.13 or newer from https://nodejs.org."; exit 1
fi
[ -f .env ] || cp .env.example .env
PORT_VAL=$(grep -E '^PORT=' .env | cut -d= -f2); PORT_VAL=${PORT_VAL:-8080}
( sleep 2; URL="http://localhost:${PORT_VAL}/"; if command -v open >/dev/null; then open "$URL"; elif command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1; fi ) &
exec node --disable-warning=ExperimentalWarning server/index.js
