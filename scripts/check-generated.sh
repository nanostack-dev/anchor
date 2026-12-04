#!/usr/bin/env bash
# Fails when the generated code under apps/anchor differs from what
# `nanostack gen` produces from a fresh database, or when the OpenAPI Go files
# (internal/api/gen.go, clients/go/*.gen.go) differ from what oapi-codegen
# produces from openapi.yaml: what the Dagger generated-code check runs,
# outside Dagger so Go's caches stay warm.
#
# Usage: scripts/check-generated.sh   (needs Docker and Go)
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
name="anchor-nanogen-$$"
openapi_files=(apps/anchor/internal/api/gen.go clients/go/client.gen.go clients/go/types.gen.go)

# Regenerates the OpenAPI Go files as generate_anchor.sh does (offline: the
# generator is a `go tool`), compares them with the copies taken before, and
# restores them, so a dirty checkout stays as it was.
check_openapi_generated() {
  local before cleaned file
  before="$(mktemp -d)"
  cleaned="$(mktemp)"
  for file in "${openapi_files[@]}"; do
    mkdir -p "$before/$(dirname "$file")"
    cp "$root_dir/$file" "$before/$file"
  done
  (
    cd "$root_dir/apps/anchor"
    ../../scripts/client-spec.sh ./cmd/http/openapi.yaml "$cleaned"
    go tool oapi-codegen --config=codegen.yaml ./cmd/http/openapi.yaml
    go tool oapi-codegen --config=client-types-codegen.yaml "$cleaned"
    go tool oapi-codegen --config=client-codegen.yaml "$cleaned"
  )
  local status=0
  for file in "${openapi_files[@]}"; do
    if ! diff -u "$before/$file" "$root_dir/$file" > "$before/diff"; then
      status=1
      head -60 "$before/diff"
      cp "$before/$file" "$root_dir/$file"
    fi
  done
  rm -rf "$before" "$cleaned"
  if [[ $status -ne 0 ]]; then
    printf 'Generated OpenAPI code is stale: edit apps/anchor/cmd/http/openapi.yaml, then run apps/anchor/generate_anchor.sh and commit the result. Never hand-edit a generated file.\n' >&2
  fi
  return $status
}

if [[ ${1:-} == --openapi-only ]]; then
  check_openapi_generated
  exit
fi
# Keep the image equal to generatedCode in .dagger/modules/anchor/main.dang.
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD=nanogen -e NO_TS_TUNE=true \
  -p 127.0.0.1::5432 timescale/timescaledb:2.23.0-pg18 > /dev/null
trap 'docker stop "$name" > /dev/null 2>&1 || true' EXIT
port="$(docker port "$name" 5432/tcp | head -1 | sed 's/.*://')"
# Over TCP: during its init the server listens on the Unix socket only.
for _ in $(seq 120); do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres > /dev/null 2>&1; then break; fi
  sleep 0.5
done
docker exec "$name" pg_isready -h 127.0.0.1 -U postgres > /dev/null

cd "$root_dir/apps/anchor"
GOWORK=off NANO_GEN_DATABASE_URL="postgres://postgres:nanogen@127.0.0.1:$port/postgres?sslmode=disable" \
  go tool nanostack gen -check -fresh -diff
check_openapi_generated
