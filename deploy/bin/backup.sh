#!/usr/bin/env bash
# Encrypted Postgres backup to Cloudflare R2.
# Usage: backup.sh <staging|prod>
#
# pg_dump -Fc | age (public key only) -> temp file -> rclone -> r2:escolinha-backups/daily/<env>/
# Sundays also copy to weekly/, the 1st of the month also to monthly/ (server-side copies).
# Any failure exits non-zero and skips the heartbeat, so healthchecks.io alerts.
# Plaintext never touches disk; the private age key is never on this machine.
set -euo pipefail

BASE="${ESCOLINHA_BASE:-/opt/escolinha}"
BUCKET="${BACKUP_BUCKET:-r2:escolinha-backups}"
AGE_RECIPIENTS="${AGE_RECIPIENTS:-$BASE/backup/age.pub}"

# Prints one retention prefix per line for the given UTC date (YYYY-MM-DD).
backup_prefixes() {
  local day="$1"
  echo daily
  [[ "$(date -u -d "$day" +%u)" == 7 ]] && echo weekly
  [[ "${day:8:2}" == 01 ]] && echo monthly
  return 0
}

main() {
  local environment="${1:-}"
  [[ "$environment" =~ ^(staging|prod)$ ]] || { echo "usage: backup.sh <staging|prod>" >&2; exit 2; }

  local stamp today container tmp name
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  today="$(date -u +%Y-%m-%d)"
  name="$environment-$stamp.dump.age"

  container="$(docker ps -q \
    --filter "label=com.docker.compose.project=escolinha-$environment" \
    --filter "label=com.docker.compose.service=postgres" | head -n1)"
  [[ -n "$container" ]] || { echo "postgres container for $environment not running" >&2; exit 1; }

  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064  # expand now: tmp is local and out of scope when the trap fires
  trap "rm -rf '$tmp'" EXIT

  docker exec "$container" pg_dump -U escolinha -Fc escolinha \
    | age -R "$AGE_RECIPIENTS" -o "$tmp/$name"
  [[ -s "$tmp/$name" ]] || { echo "empty backup" >&2; exit 1; }

  rclone copyto "$tmp/$name" "$BUCKET/daily/$environment/$name"
  local prefix
  while read -r prefix; do
    [[ "$prefix" == daily ]] && continue
    rclone copyto "$BUCKET/daily/$environment/$name" "$BUCKET/$prefix/$environment/$name"
  done < <(backup_prefixes "$today")

  local heartbeat="$BASE/backup/$environment.heartbeat"
  if [[ -r "$heartbeat" ]]; then
    curl -fsS --retry 3 -m 15 -o /dev/null "$(<"$heartbeat")"
  fi
  echo "backup ok $environment $name"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
