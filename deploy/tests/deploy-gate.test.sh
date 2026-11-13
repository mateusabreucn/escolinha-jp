#!/usr/bin/env bash
# Tests for the SSH forced-command gate and the argument validation of deploy.sh.
# Plain bash on purpose: no dependencies, runs anywhere (CI included).
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
gate="$here/../bin/deploy-gate.sh"
deploy="$here/../bin/deploy.sh"
sha="0123456789abcdef0123456789abcdef01234567"
failures=0

check() { # check <name> <expected exit> <actual exit>
  if [[ "$2" == "$3" ]]; then echo "ok   - $1"; else echo "FAIL - $1 (expected exit $2, got $3)"; failures=$((failures + 1)); fi
}

run_gate() { # run_gate <ssh original command>; sets $out and $code
  out="$(SSH_ORIGINAL_COMMAND="$1" DEPLOY_GATE_DRY_RUN=1 bash "$gate" 2>&1)"
  code=$?
}

run_gate "deploy staging $sha"
check "staging with valid sha is accepted" 0 "$code"
if [[ "$out" == "sudo /opt/escolinha/bin/deploy.sh staging $sha" ]]; then echo "ok   - prints the exact command"; else echo "FAIL - unexpected output: $out"; failures=$((failures + 1)); fi

run_gate "deploy prod $sha";                check "prod with valid sha is accepted" 0 "$code"
run_gate "deploy staging abc123";           check "short sha is rejected" 2 "$code"
run_gate "deploy staging ${sha^^}";         check "uppercase sha is rejected" 2 "$code"
run_gate "deploy dev $sha";                 check "unknown environment is rejected" 2 "$code"
run_gate "deploy staging $sha extra";       check "extra argument is rejected" 2 "$code"
run_gate "deploy staging $sha; rm -rf /";   check "command chaining is rejected" 2 "$code"
run_gate "deploy staging \$(id)$sha";       check "command substitution is rejected" 2 "$code"
run_gate $'deploy staging '"$sha"$'\nid';   check "embedded newline is rejected" 2 "$code"
run_gate "deploy  staging $sha";            check "double space is rejected" 2 "$code"
run_gate "bash";                            check "arbitrary command is rejected" 2 "$code"
run_gate "";                                check "empty command is rejected" 2 "$code"
if [[ "$out" == *rejected* ]]; then echo "ok   - rejection says 'rejected'"; else echo "FAIL - rejection message missing: $out"; failures=$((failures + 1)); fi

out="$(env -u SSH_ORIGINAL_COMMAND DEPLOY_GATE_DRY_RUN=1 bash "$gate" 2>&1)"; check "unset command (interactive login) is rejected" 2 "$?"

# deploy.sh validates its arguments before touching anything else (so these run without root).
bash "$deploy" >/dev/null 2>&1;                 check "deploy.sh without arguments exits 2" 2 "$?"
bash "$deploy" dev "$sha" >/dev/null 2>&1;      check "deploy.sh rejects unknown environment" 2 "$?"
bash "$deploy" staging abc >/dev/null 2>&1;     check "deploy.sh rejects short sha" 2 "$?"
bash "$deploy" staging "$sha" extra >/dev/null 2>&1; check "deploy.sh rejects extra argument" 2 "$?"

if ((failures > 0)); then echo "$failures test(s) failed"; exit 1; fi
echo "all tests passed"
