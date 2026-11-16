#!/usr/bin/env bash
# Deploys one commit to one environment. Runs as root through a single sudoers rule:
#   deploy ALL=(root) NOPASSWD: /opt/escolinha/bin/deploy.sh
# Usage: deploy.sh <staging|prod> <40-char sha>
set -euo pipefail

usage_error() {
  echo "usage: deploy.sh <staging|prod> <40-char lowercase sha>" >&2
  exit 2
}

[[ $# -eq 2 ]] || usage_error
environment="$1"
sha="$2"
[[ "$environment" == "staging" || "$environment" == "prod" ]] || usage_error
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || usage_error

# sudo may hand us another HOME; registry credentials (docker login ghcr.io) live in root's.
export HOME=/root
export DOCKER_CONFIG=/root/.docker
export IMAGE_TAG="$sha"

# Overridable only for tests: sudo resets the environment, so the real deploy always uses these defaults.
base="${ESCOLINHA_BASE:-/opt/escolinha}"
stack_dir="$base/$environment"
health_timeout_seconds="${DEPLOY_HEALTH_TIMEOUT:-90}"

cd "$stack_dir"
compose=(docker compose -f compose.yml)

# One deploy at a time per environment. The lock lives in the root-owned stack dir, not in
# world-writable /var/lock, so no other local user can hold or pre-create it.
exec 9>"$stack_dir/.deploy.lock"
flock -n 9 || { echo "another deploy is running for $environment" >&2; exit 1; }

services=(api web site)

# Prints "<health> <image>" for one service, or "none -" when it is not running.
service_state() {
  local container
  container="$("${compose[@]}" ps -q "$1" 2>/dev/null || true)"
  [[ -n "$container" ]] || { echo "none -"; return; }
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.Config.Image}}' \
    "$container" 2>/dev/null || echo "none -"
}

# True when every service runs the image for $sha and reports healthy.
stack_is() {
  local service
  for service in "${services[@]}"; do
    [[ "$(service_state "$service")" == "healthy ghcr.io/mateusabreucn/escolinha-$service:$1" ]] || return 1
  done
}

# Skip only when the running containers really are this sha; the marker alone can be stale
# (a deploy that timed out may leave newer containers running).
if [[ "$(cat .deployed 2>/dev/null || true)" == "$sha" ]] && stack_is "$sha"; then
  echo "already deployed $environment $sha"
  exit 0
fi
rm -f .deployed

# Back up prod before touching it, except on the very first deploy (no database yet).
if [[ "$environment" == "prod" ]] && [[ -n "$("${compose[@]}" ps -q postgres 2>/dev/null || true)" ]]; then
  "$base/bin/backup.sh" prod
elif [[ "$environment" == "prod" ]]; then
  echo "no prod database running yet; skipping pre-deploy backup"
fi

"${compose[@]}" pull
"${compose[@]}" --profile migrate run --rm migrate
"${compose[@]}" up -d --remove-orphans

deadline=$((SECONDS + health_timeout_seconds))
until stack_is "$sha"; do
  if ((SECONDS >= deadline)); then
    echo "health check failed" >&2
    exit 1
  fi
  sleep 3
done

echo "$sha" > .deployed

# Free disk: drop images of other versions that no container uses (removal of in-use images fails).
for service in "${services[@]}"; do
  docker images "ghcr.io/mateusabreucn/escolinha-$service" --format '{{.Repository}}:{{.Tag}}' \
    | grep -v ":$sha\$" | xargs -r docker rmi >/dev/null 2>&1 || true
done

echo "deployed $environment $sha"
