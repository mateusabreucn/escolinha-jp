#!/usr/bin/env bash
# Deploys one commit to one environment. Runs as root through a single sudoers rule:
#   deploy ALL=(root) NOPASSWD: /opt/escolinha/bin/deploy.sh
# Usage: deploy.sh <staging|prod> <40-char sha>
#
# The work runs in a detached worker (own session, output to a log file) and this process only
# streams that log. If the SSH session drops, the deploy still finishes; read the result in
# /opt/escolinha/<environment>/logs/.
set -euo pipefail

usage_error() {
  echo "usage: deploy.sh <staging|prod> <40-char lowercase sha>" >&2
  exit 2
}

# Internal: how this script calls itself for the detached part. The SSH gate never passes it.
worker=false
if [[ "${1:-}" == "--worker" ]]; then
  worker=true
  shift
fi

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
self="$(realpath "${BASH_SOURCE[0]}")"
health_timeout_seconds="${DEPLOY_HEALTH_TIMEOUT:-90}"

cd "$stack_dir"
compose=(docker compose -f compose.yml)

# One deploy at a time per environment. The lock lives in the root-owned stack dir, not in
# world-writable /var/lock, so no other local user can hold or pre-create it. The worker inherits the
# locked descriptor, so the lock lasts exactly as long as the work, even when this process is gone.
if [[ "$worker" == false ]]; then
  exec 9>"$stack_dir/.deploy.lock"
  flock -n 9 || { echo "another deploy is running for $environment (see $stack_dir/logs/)" >&2; exit 1; }

  log_dir="$stack_dir/logs"
  log="$log_dir/$(date -u +%Y%m%dT%H%M%SZ)-$sha.log"
  mkdir -p "$log_dir"
  (umask 077 && : > "$log")
  logs=("$log_dir"/*.log)
  if ((${#logs[@]} > 20)); then rm -f -- "${logs[@]:0:${#logs[@]}-20}"; fi

  setsid bash "$self" --worker "$environment" "$sha" </dev/null >>"$log" 2>&1 &
  worker_pid=$!
  exec 9>&-

  # tail ends with the worker, or earlier if the client is gone; only the worker decides the result.
  echo "deploy log: $log" || true
  tail -n +1 -f --pid="$worker_pid" "$log" || true
  worker_status=0
  wait "$worker_pid" || worker_status=$?
  exit "$worker_status"
fi
# Fails when the worker is started by hand, without the inherited lock.
flock -n 9 || { echo "--worker is internal; run: deploy.sh $environment $sha" >&2; exit 1; }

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
