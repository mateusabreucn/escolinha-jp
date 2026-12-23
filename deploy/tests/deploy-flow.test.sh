#!/usr/bin/env bash
# Control flow of deploy.sh against a fake docker: idempotency, stale marker, prod backup, and the
# detached worker that outlives the SSH session.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work/state/hold_pull"; rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/base/bin" "$work/base/staging" "$work/base/prod" "$work/state"
ln -s "$here/fixtures/fake-docker" "$work/bin/docker"
# shellcheck disable=SC2016  # $1 belongs to the generated script
printf '#!/usr/bin/env bash\necho "backup ran $1"\n' > "$work/base/bin/backup.sh"
chmod +x "$work/base/bin/backup.sh"
export PATH="$work/bin:$PATH" FAKE_DOCKER_STATE="$work/state" ESCOLINHA_BASE="$work/base" DEPLOY_HEALTH_TIMEOUT=2

a="$(printf 'a%.0s' {1..40})"
b="$(printf 'b%.0s' {1..40})"
failures=0
# The timeout turns a hang into a failure (exit 124) instead of blocking the whole test run.
deploy() { out="$(timeout 10 bash "$here/../bin/deploy.sh" "$@" 2>&1)"; code=$?; }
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

# --- Detached deploy: a dropped SSH session must not stop it. ---
ok() { echo "ok   - $1"; }
bad() { echo "FAIL - $1"; failures=$((failures + 1)); }
wait_for() { # wait_for <command...>: polls for up to 5 s
  local tries
  for ((tries = 0; tries < 100; tries++)); do "$@" && return 0; sleep 0.05; done
  return 1
}
# shellcheck disable=SC2329  # called through wait_for
deployed_is() { [[ "$(cat "$work/base/staging/.deployed" 2>/dev/null)" == "$1" ]]; }
latest_log() { find "$work/base/staging/logs" -name '*.log' 2>/dev/null | sort | tail -n1; }

rm -f "$work/state"/* "$work/base/staging/.deployed"
touch "$work/state/hold_pull"
# setsid gives the "SSH session" its own process group, so killing it is like sshd dropping the client.
setsid bash "$here/../bin/deploy.sh" staging "$a" >"$work/session.out" 2>&1 &
session=$!
wait_for test -f "$work/state/pull_started" || bad "deploy never reached the pull"
kill -HUP -- "-$session"; kill -KILL -- "-$session" 2>/dev/null
wait "$session" 2>/dev/null

deploy staging "$b"; expect "second deploy is refused while the first still runs" 1 "another deploy is running for staging"
rm -f "$work/state/hold_pull"
if wait_for deployed_is "$a"; then ok "deploy completes after the SSH session is killed"; else bad "deploy died with the SSH session"; fi
log="$(latest_log)"
# shellcheck disable=SC2329  # called through wait_for
finished_in_log() { grep -qx "deployed staging $a" "$log" 2>/dev/null; }
if wait_for finished_in_log; then ok "log file has the result of the dropped deploy"; else bad "log file lacks the result ($log)"; fi
if [[ -n "$log" && "$(stat -c %a "$log")" == 600 ]]; then ok "log file is private to root"; else bad "log file mode is not 600 ($log)"; fi
wait_for flock -n "$work/base/staging/.deploy.lock" true || bad "lock still held after the deploy ended"
deploy staging "$a"; expect "re-running after the drop is a no-op" 0 "already deployed staging $a"

# The client can also vanish without a signal: the output pipe just closes.
rm -f "$work/base/staging/.deployed"
bash "$here/../bin/deploy.sh" staging "$b" 2>&1 | head -n0
if wait_for deployed_is "$b"; then ok "deploy completes when its output pipe closes"; else bad "deploy died with its output pipe"; fi
wait_for flock -n "$work/base/staging/.deploy.lock" true || bad "lock still held after the pipe closed"

deploy staging "$a"; expect "worker output is streamed to the caller" 0 "pulled $a"
if [[ "$(grep -cx "deployed staging $a" <<<"$out")" == 1 ]]; then ok "result line is printed once, as CI expects"; else bad "result line missing or repeated: $out"; fi

deploy --worker staging "$b"; expect "worker mode refuses to run without the inherited lock" 1 "--worker is internal"

# Old logs are pruned.
for i in {10..40}; do : > "$work/base/staging/logs/20200101T0000${i}Z-$a.log" 2>/dev/null; done
deploy staging "$b"
count="$(find "$work/base/staging/logs" -name '*.log' 2>/dev/null | wc -l)"
if [[ "$count" == 20 && "$(latest_log)" == *"-$b.log" ]]; then ok "keeps the newest 20 logs"; else bad "expected 20 logs with the newest kept, got $count"; fi

exit "$failures"
