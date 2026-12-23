#!/usr/bin/env bash
# Supply-chain pins: actions by commit SHA, base images by digest, and Dependabot watching all of them.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
failures=0

check_empty() { # check_empty <name> <offending lines>
  if [[ -z "$2" ]]; then echo "ok   - $1"; else
    echo "FAIL - $1:"; printf '%s\n' "$2"; failures=$((failures + 1)); fi
}

cd "$repo" || exit 1

# `uses: ./…` is a local workflow at the same commit, so it needs no pin.
check_empty "every action is pinned as <40-hex sha> # vX.Y.Z" "$(
  grep -nE '^[[:space:]]*(- )?uses:' .github/workflows/*.yml \
    | grep -vE 'uses: \./' \
    | grep -vE 'uses: [^@[:space:]]+@[0-9a-f]{40} # v[0-9]+\.[0-9]+\.[0-9]+$'
)"

check_empty "every Dockerfile base image is pinned by digest" "$(
  grep -nE '^FROM ' deploy/docker/*.Dockerfile \
    | grep -vE 'FROM [a-z0-9./-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}( AS [a-z]+)?$'
)"

# Our own images are tagged by commit SHA (IMAGE_TAG). The dev compose file is never deployed.
check_empty "every third-party image in a deployed compose file is pinned by digest" "$(
  grep -nE '^[[:space:]]+image:' deploy/compose.*.yml \
    | grep -vE '^deploy/compose\.dev\.yml:|:\$\{IMAGE_TAG:' \
    | grep -vE '@sha256:[0-9a-f]{64}$'
)"

# <ecosystem>:<directory> pairs Dependabot must watch, or the pins above go stale.
watched="$(awk '/package-ecosystem:/ {e=$NF} /^[[:space:]]+directory:/ {print e ":" $NF}' .github/dependabot.yml)"
for pair in github-actions:/ docker:/deploy/docker docker-compose:/deploy; do
  if grep -qx "$pair" <<<"$watched"; then echo "ok   - Dependabot watches $pair"; else
    echo "FAIL - Dependabot does not watch $pair"; failures=$((failures + 1)); fi
done

if ((failures > 0)); then echo "$failures test(s) failed"; exit 1; fi
echo "all tests passed"
