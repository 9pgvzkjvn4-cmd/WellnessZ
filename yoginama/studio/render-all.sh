#!/usr/bin/env bash
# Renders the five demo episodes (skipping any already produced), then imports them into the app database.
# Pass --force to render again.
set -euo pipefail
cd "$(dirname "$0")/.."
for s in healthy-back-02 healthy-back-03 calm-mind-03 calm-mind-04 deep-sleep-06; do
  if [[ "${1:-}" != "--force" && -f "media/episodes/$s/video.mp4" && -f "media/episodes/$s/timeline.json" ]]; then
    echo "[$s] already rendered, skipping"; continue
  fi
  python3 studio/render.py "$s"
done
