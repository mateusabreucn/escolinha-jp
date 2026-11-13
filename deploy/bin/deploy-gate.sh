#!/usr/bin/env bash
# SSH forced command for the `deploy` user (authorized_keys: restrict,command="…/deploy-gate.sh").
# The only thing the CI key can do is `deploy <staging|prod> <40-char sha>`.
set -euo pipefail

reject() {
  echo "rejected" >&2
  exit 2
}

command_line="${SSH_ORIGINAL_COMMAND:-}"

# Exact match, single spaces, lowercase hex: no globbing, no shell metacharacters, no extra arguments.
if [[ ! "$command_line" =~ ^deploy\ (staging|prod)\ ([0-9a-f]{40})$ ]]; then
  reject
fi
environment="${BASH_REMATCH[1]}"
sha="${BASH_REMATCH[2]}"

if [[ "${DEPLOY_GATE_DRY_RUN:-}" == "1" ]]; then
  echo "sudo /opt/escolinha/bin/deploy.sh $environment $sha"
  exit 0
fi

exec sudo /opt/escolinha/bin/deploy.sh "$environment" "$sha"
