#!/usr/bin/env bash
# Restore drill: download a backup, decrypt it, load it into a throwaway Postgres and count rows.
# Usage: AGE_IDENTITY_FILE=/path/to/age.key restore-check.sh <staging|prod> <object-key>
#   object-key is relative to the bucket, e.g. daily/staging/staging-20261114T060000Z.dump.age
# Run on a machine that has the private key (never the VPS). Needs rclone (remote "r2"), age, docker.
set -euo pipefail

environment="${1:-}"
key="${2:-}"
[[ "$environment" =~ ^(staging|prod)$ && -n "$key" ]] || {
  echo "usage: AGE_IDENTITY_FILE=... restore-check.sh <staging|prod> <object-key>" >&2
  exit 2
}
: "${AGE_IDENTITY_FILE:?set AGE_IDENTITY_FILE to the age private key}"
BUCKET="${BACKUP_BUCKET:-r2:escolinha-backups}"

tmp="$(mktemp -d)"
container="escolinha-restore-check-$$"
cleanup() {
  docker rm -f "$container" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

rclone copyto "$BUCKET/$key" "$tmp/backup.dump.age"
age -d -i "$AGE_IDENTITY_FILE" -o "$tmp/backup.dump" "$tmp/backup.dump.age"

docker run -d --name "$container" -e POSTGRES_PASSWORD=restore -e POSTGRES_USER=escolinha \
  -e POSTGRES_DB=escolinha postgres:18-alpine >/dev/null
for _ in $(seq 1 30); do
  docker exec "$container" pg_isready -h 127.0.0.1 -U escolinha -d escolinha >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$container" pg_isready -h 127.0.0.1 -U escolinha -d escolinha >/dev/null

docker exec -i "$container" pg_restore -U escolinha -d escolinha --no-owner < "$tmp/backup.dump"
echo "foundation_settings rows:"
docker exec "$container" psql -U escolinha -d escolinha -tAc "select count(*) from foundation_settings"
