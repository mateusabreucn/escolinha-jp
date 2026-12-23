#!/usr/bin/env bash
# SSH forced command for the `deploy` user. Each CI key has its own authorized_keys line, which fixes
# the only environment that key can deploy:
#   restrict,command="/opt/escolinha/bin/deploy-gate.sh staging" ssh-ed25519 …
# The only thing the key can do is `deploy <that environment> <40-char sha>`.
set -euo pipefail

reject() {
  echo "rejected" >&2
  exit 2
}

# The argument comes from authorized_keys, never from the client. Missing or unknown: fail closed.
[[ $# -eq 1 && ("$1" == "staging" || "$1" == "prod") ]] || reject
allowed_environment="$1"

command_line="${SSH_ORIGINAL_COMMAND:-}"

# Exact match, single spaces, lowercase hex: no globbing, no shell metacharacters, no extra arguments.
if [[ ! "$command_line" =~ ^deploy\ (staging|prod)\ ([0-9a-f]{40})$ ]]; then
  reject
fi
environment="${BASH_REMATCH[1]}"
sha="${BASH_REMATCH[2]}"
[[ "$environment" == "$allowed_environment" ]] || reject

if [[ "${DEPLOY_GATE_DRY_RUN:-}" == "1" ]]; then
  echo "sudo /opt/escolinha/bin/deploy.sh $environment $sha"
  exit 0
fi

exec sudo /opt/escolinha/bin/deploy.sh "$environment" "$sha"
