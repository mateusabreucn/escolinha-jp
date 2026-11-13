#!/usr/bin/env bash
# Exercises deploy/ci/fast-forward.sh against a throwaway bare remote.
set -euo pipefail
script="$(cd "$(dirname "$0")/../ci" && pwd)/fast-forward.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
check() { if [[ "$2" == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1 (expected '$3', got '$2')"; fail=1; fi; }

git init -q --bare "$work/remote.git"
git clone -q "$work/remote.git" "$work/repo" 2>/dev/null
cd "$work/repo"
git config user.email t@example.com; git config user.name t
git checkout -q -b dev
git commit -q --allow-empty -m one
git push -q origin dev
git push -q origin dev:staging
git commit -q --allow-empty -m two
git push -q origin dev
dev_sha="$(git rev-parse HEAD)"

out="$("$script" dev staging)"; code=$?
check "fast-forward succeeds" "$code" "0"
check "prints source sha" "$out" "$dev_sha"
check "target moved" "$(git ls-remote origin refs/heads/staging | cut -f1)" "$dev_sha"

out="$("$script" dev staging)"
check "re-running is a no-op that succeeds" "$out" "$dev_sha"

# diverge staging: commit directly on the target
git checkout -q -b scratch staging 2>/dev/null || git checkout -q -b scratch origin/staging
git commit -q --allow-empty -m hotfix
git push -q origin scratch:staging
staging_sha="$(git rev-parse HEAD)"
git commit -q --allow-empty -m three
git checkout -q dev; git commit -q --allow-empty -m four; git push -q origin dev

set +e; "$script" dev staging 2>/dev/null; code=$?; set -e
check "diverged target is rejected" "$code" "1"
check "diverged target is untouched" "$(git ls-remote origin refs/heads/staging | cut -f1)" "$staging_sha"

DRY_RUN=1 "$script" staging prod >/dev/null 2>&1 && prod_code=0 || prod_code=$?
check "missing target branch fails" "$prod_code" "128"

exit "$fail"
