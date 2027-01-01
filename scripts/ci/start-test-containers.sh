#!/usr/bin/env bash
# Starts the component and service suites' Postgres and Redis in the
# background, and pulls Mailpit's image, so they are ready by the time Go has
# compiled the tests (they took 5 s to start after a 22 s compile).
#
# The suites use these containers instead of starting their own when
# ANCHOR_IT_POSTGRES_ADDR and ANCHOR_IT_REDIS_ADDR are set
# (apps/anchor/cmd/it/shared/test_setup.go); this script exports both to the
# following GitHub Actions steps. Keep the images and settings equal to
# test_setup.go and the Mailpit helper.
#
# Usage: scripts/ci/start-test-containers.sh        (in a GitHub Actions step)
#        scripts/ci/start-test-containers.sh logs   (after a failed run: what
#        Docker said while the containers started, and what they logged)
set -euo pipefail

readonly logs="${RUNNER_TEMP:?}/test-containers"

if [[ ${1:-} == logs ]]; then
  tail -n 50 "$logs"/*.log || true
  docker ps -a || true
  for name in anchor-it-postgres anchor-it-redis; do
    echo "== docker logs $name"
    docker logs --tail 50 "$name" 2>&1 || true
  done
  exit 0
fi

# Below 32768: Linux gives outgoing connections, such as an image pull, the
# ports above, and Postgres then failed with "address already in use".
readonly postgres_addr=127.0.0.1:15432
readonly redis_addr=127.0.0.1:16379

mkdir -p "$logs"

start_in_background() {
  local name=$1
  shift
  nohup "$@" > "$logs/$name.log" 2>&1 &
}

start_in_background postgres docker run -d --name anchor-it-postgres -p "$postgres_addr:5432" \
  -e POSTGRES_DB=anchor -e POSTGRES_USER=anchor -e POSTGRES_PASSWORD=anchor -e NO_TS_TUNE=true \
  timescale/timescaledb:2.23.0-pg18
start_in_background redis docker run -d --name anchor-it-redis -p "$redis_addr:6379" redis:7-alpine
start_in_background mailpit docker pull -q axllent/mailpit:v1.20

echo "ANCHOR_IT_POSTGRES_ADDR=$postgres_addr" >> "$GITHUB_ENV"
echo "ANCHOR_IT_REDIS_ADDR=$redis_addr" >> "$GITHUB_ENV"
