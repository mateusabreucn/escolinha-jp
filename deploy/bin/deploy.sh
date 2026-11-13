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

base=/opt/escolinha
stack_dir="$base/$environment"
health_timeout_seconds=90

cd "$stack_dir"
compose=(docker compose -f compose.yml)

# One deploy at a time per environment.
exec 9>"/var/lock/escolinha-deploy-$environment.lock"
flock -n 9 || { echo "another deploy is running for $environment" >&2; exit 1; }

api_health() {
  local container
  container="$("${compose[@]}" ps -q api 2>/dev/null || true)"
  [[ -n "$container" ]] || { echo "none"; return; }
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" 2>/dev/null || echo "none"
}

if [[ "$(cat .deployed 2>/dev/null || true)" == "$sha" && "$(api_health)" == "healthy" ]]; then
  echo "already deployed $environment $sha"
  exit 0
fi

if [[ "$environment" == "prod" ]]; then
  "$base/bin/backup.sh" prod
fi

"${compose[@]}" pull
"${compose[@]}" --profile migrate run --rm migrate
"${compose[@]}" up -d --remove-orphans

deadline=$((SECONDS + health_timeout_seconds))
until [[ "$(api_health)" == "healthy" ]]; do
  if ((SECONDS >= deadline)); then
    echo "health check failed" >&2
    exit 1
  fi
  sleep 3
done

echo "$sha" > .deployed
echo "deployed $environment $sha"
