#!/usr/bin/env bash
# Assemble the deployable product zip: dist/medassettracker-<version>.zip
#   tools/build-dist.sh               # builds the WAR (unit tests included) and packages
#   tools/build-dist.sh --skip-build  # package the existing target/medassettracker.war
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="${MAT_VERSION:-1.0.0}"
MVN="${MVN:-./mvnw}"
if [ "${1:-}" != "--skip-build" ]; then
  "$MVN" -B -q clean package
fi
# Deployment guide PDF (needs markdown-it-py and Node.js Playwright; the committed PDF is used if this fails)
python3 tools/docs/build-pdf.py >/dev/null || echo "WARNING: PDF not regenerated; using docs/MedAssetTracker_Deployment_Guide.pdf as committed" >&2
[ -f target/medassettracker.war ] || { echo "target/medassettracker.war missing" >&2; exit 1; }
NAME="medassettracker-$VERSION"
STAGE="$ROOT/dist/$NAME"
rm -rf "$STAGE" "$ROOT/dist/$NAME.zip"
mkdir -p "$STAGE"/{app,database,deploy,docs,source,tests}
cp target/medassettracker.war "$STAGE/app/"
cp -r database/bootstrap database/config database/scripts database/verify "$STAGE/database/"
mkdir -p "$STAGE/database/migrations" "$STAGE/database/demo-data"
cp src/main/resources/db/migration/*.sql "$STAGE/database/migrations/"
cp src/main/resources/db/demo/*.sql "$STAGE/database/demo-data/"
cp -r deploy/. "$STAGE/deploy/"
rm -f "$STAGE/deploy/.env"
cp -r docs/. "$STAGE/docs/"
cp README.md "$STAGE/"
# source/ is a complete, buildable checkout (the container tests read database/bootstrap from it)
cp -r pom.xml mvnw mvnw.cmd .mvn src database deploy docs README.md "$STAGE/source/"
rm -f "$STAGE/source/deploy/.env"
mkdir -p "$STAGE/source/tools" && cp -r tools/seed tools/test tools/docs tools/build-dist.sh "$STAGE/source/tools/"
find "$STAGE" -name __pycache__ -type d -prune -exec rm -rf {} +
cp tools/test/*.py "$STAGE/tests/"
echo "$VERSION" > "$STAGE/VERSION"
(cd "$STAGE" && git -C "$ROOT" rev-parse --short HEAD > BUILD_COMMIT 2>/dev/null || true)
(cd "$STAGE" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
(cd "$ROOT/dist" && zip -qr "$NAME.zip" "$NAME")
echo "Built dist/$NAME.zip ($(du -h "$ROOT/dist/$NAME.zip" | cut -f1))"
