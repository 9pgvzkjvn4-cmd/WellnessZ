#!/bin/sh
# Start-up: copy bundled media into an empty media folder, create or update the database, seed (idempotent), then serve.
set -e
if [ -z "$(ls -A /app/media 2>/dev/null)" ]; then
  echo "media folder is empty: copying the bundled poses, brand images and demo episodes"
  cp -R /app/media-seed/. /app/media/
fi
prisma db push --schema /app/prisma/schema.prisma --skip-generate
node dist/seed.cjs
exec "$@"
