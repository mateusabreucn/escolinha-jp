#!/usr/bin/env bash
# Control flow of deploy.sh against a fake docker: idempotency, stale marker, prod backup.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/base/bin" "$work/base/staging" "$work/base/prod" "$work/state"
ln -s "$here/fixtures/fake-docker" "$work/bin/docker"
# shellcheck disable=SC2016  # $1 belongs to the generated script
printf '#!/usr/bin/env bash\necho "backup ran $1"\n' > "$work/base/bin/backup.sh"
chmod +x "$work/base/bin/backup.sh"
export PATH="$work/bin:$PATH" FAKE_DOCKER_STATE="$work/state" ESCOLINHA_BASE="$work/base" DEPLOY_HEALTH_TIMEOUT=2

a="$(printf 'a%.0s' {1..40})"
b="$(printf 'b%.0s' {1..40})"
failures=0
deploy() { out="$(bash "$here/../bin/deploy.sh" "$@" 2>&1)"; code=$?; }
expect() { # expect <name> <exit> <output substring>
  if [[ "$code" == "$2" && "$out" == *"$3"* ]]; then echo "ok   - $1"; else
    echo "FAIL - $1 (exit $code, output: $out)"; failures=$((failures + 1)); fi
}

deploy staging "$a"; expect "first deploy succeeds" 0 "deployed staging $a"
deploy staging "$a"; expect "same sha again is a no-op" 0 "already deployed staging $a"

touch "$work/state/fail_health"
deploy staging "$b"; expect "unhealthy deploy fails" 1 "health check failed"
if [[ -e "$work/base/staging/.deployed" ]]; then
  echo "FAIL - marker left after failed deploy"; failures=$((failures + 1))
else echo "ok   - failed deploy clears the marker"; fi

rm "$work/state/fail_health"
sed -i 's/^starting/healthy/' "$work/state/api" "$work/state/web" "$work/state/site"
deploy staging "$a"; expect "rollback redeploys although B came up late" 0 "deployed staging $a"
if grep -q ":$a" "$work/state/api"; then echo "ok   - api runs A after rollback"; else
  echo "FAIL - api does not run A"; failures=$((failures + 1)); fi

rm -f "$work/state"/*
deploy prod "$a"; expect "first prod deploy skips the backup" 0 "skipping pre-deploy backup"
deploy prod "$b"; expect "later prod deploys back up first" 0 "backup ran prod"

exit "$failures"
