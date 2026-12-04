#!/usr/bin/env bash
# Test, build the web app, regenerate reports and workbook, and write release/FindPolicy.zip
set -euo pipefail
cd "$(dirname "$0")/.."
echo "1/5 tests";    node --test test/engine.test.js >/dev/null && echo "    all tests passed"
echo "2/5 web app";  node build/build.js
echo "3/5 reports";  rm -rf reports && node cli/findpolicy.js --all --out reports
echo "4/5 workbook"; python3 scripts/make_workbook.py
echo "5/5 zip"
mkdir -p release
STAGE="$(mktemp -d)/FindPolicy"
mkdir -p "$STAGE"
cp -r README.md package.json data src cli build scenarios test docs reports cowork scripts "$STAGE"/
mkdir -p "$STAGE/web" && cp web/FindPolicy.html web/template.html "$STAGE/web/"
cp web/FindPolicy.html "$STAGE/START-HERE-FindPolicy.html"
rm -f release/FindPolicy.zip
(cd "$(dirname "$STAGE")" && zip -qr -X "$OLDPWD/release/FindPolicy.zip" FindPolicy)
rm -rf "$(dirname "$STAGE")"
echo "Wrote release/FindPolicy.zip ($(du -h release/FindPolicy.zip | cut -f1))"
