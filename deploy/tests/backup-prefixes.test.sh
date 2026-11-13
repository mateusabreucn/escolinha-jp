#!/usr/bin/env bash
# Tests backup_prefixes from deploy/bin/backup.sh (sourced, so main does not run).
# shellcheck source=/dev/null
source "$(cd "$(dirname "$0")/../bin" && pwd)/backup.sh"
set -euo pipefail

fail=0
check() {
  local got
  got="$(backup_prefixes "$1" | tr '\n' ' ' | sed 's/ $//')"
  if [[ "$got" == "$2" ]]; then echo "ok   $1 -> $got"; else echo "FAIL $1: expected '$2', got '$got'"; fail=1; fi
}

check 2026-11-13 "daily"                  # Friday
check 2026-11-15 "daily weekly"           # Sunday
check 2026-12-01 "daily monthly"          # Tuesday, 1st
check 2026-11-01 "daily weekly monthly"   # Sunday, 1st
check 2028-02-29 "daily"                  # leap day, Tuesday

exit "$fail"
