#!/usr/bin/env bash
# Brings this checkout's services up on the server: the pinned boundary tiles, then the
# containers, rebuilt where their sources changed, without those no longer in the
# compose file. The Deploy workflow runs it after
# every push to main, and the server repository's install after cloning or pulling.
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/restore_geodata.sh
docker compose up --build -d --remove-orphans
docker image prune -f > /dev/null  # the images this build replaced
docker builder prune -f --filter until=168h > /dev/null  # build cache unused for a week
