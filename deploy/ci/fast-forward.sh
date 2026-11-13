#!/usr/bin/env bash
# Fast-forward <target> to <source> on origin. Never forces.
# Usage: fast-forward.sh <source> <target>   (prints the promoted SHA on stdout)
# Set DRY_RUN=1 to run the guard without pushing.
set -euo pipefail

source_branch="${1:?usage: fast-forward.sh <source> <target>}"
target_branch="${2:?usage: fast-forward.sh <source> <target>}"

git fetch --quiet origin "$source_branch" "$target_branch"
if ! git merge-base --is-ancestor "origin/$target_branch" "origin/$source_branch"; then
  echo "origin/$target_branch is not an ancestor of origin/$source_branch; refusing to promote (no force push)." >&2
  exit 1
fi
sha="$(git rev-parse "origin/$source_branch")"
if [[ -z "${DRY_RUN:-}" ]]; then
  git push --quiet origin "$sha:refs/heads/$target_branch"
fi
echo "$sha"
