#!/usr/bin/env bash
# Validates the M9 staging compose, env example, web.Dockerfile, web.Caddyfile and deploy.yml
# safety rules (DEV-319: the site URL is a runtime setting, never a build argument).
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
compose_file="$repo/deploy/compose.staging.yml"
env_example="$repo/deploy/staging.env.example"
web_dockerfile="$repo/deploy/docker/web.Dockerfile"
deploy_workflow="$repo/.github/workflows/deploy.yml"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

failures=0
pass() { echo "ok   - $1"; }
fail() { echo "FAIL - $1"; failures=$((failures + 1)); }

check_grep() { # check_grep <name> <pattern> <file>
  if grep -Eq "$2" "$3"; then pass "$1"; else fail "$1"; fi
}

check_not_grep() { # check_not_grep <name> <pattern> <file>
  if grep -Eq "$2" "$3"; then fail "$1"; else pass "$1"; fi
}

# 1. Unique aliases on proxy only (never bare service names between api and site).
check_grep "compose sets site API_INTERNAL_URL to escolinha-staging-api" \
  'API_INTERNAL_URL:[[:space:]]*http://escolinha-staging-api:3000' "$compose_file"
check_not_grep "compose does not use bare http://api:3000" \
  'http://api:3000' "$compose_file"
check_grep "staging.env.example sets SITE_REVALIDATE_URL to escolinha-staging-site" \
  '^SITE_REVALIDATE_URL=http://escolinha-staging-site:3100/api/revalidate$' "$env_example"
check_not_grep "staging.env.example does not use bare http://site:3100" \
  'http://site:3100' "$env_example"

# 2. Required variables and NEXT_PUBLIC_SITE_URL in compose.
check_grep "compose requires SITE_REVALIDATE_SECRET with :?" \
  'SITE_REVALIDATE_SECRET:[[:space:]]*\$\{SITE_REVALIDATE_SECRET:\?set SITE_REVALIDATE_SECRET\}' "$compose_file"
check_grep "compose passes NEXT_PUBLIC_SITE_URL to site" \
  'NEXT_PUBLIC_SITE_URL:[[:space:]]*\$\{VITE_PUBLIC_SITE_URL:\?set VITE_PUBLIC_SITE_URL\}' "$compose_file"
check_grep "compose preserves seed-demo profile" \
  "profiles:[[:space:]]*\['seed-demo'\]" "$compose_file"

# 3. staging.env.example documents production cutover and valid TRUSTED_PROXY_CIDR.
check_grep "staging.env.example sets TRUSTED_PROXY_CIDR to a /16 Docker subnet" \
  '^TRUSTED_PROXY_CIDR=172\.18\.0\.0/16$' "$env_example"
check_grep "staging.env.example sets VITE_PUBLIC_SITE_URL to an https URL" \
  '^VITE_PUBLIC_SITE_URL=https://[^[:space:]]+' "$env_example"
check_grep "staging.env.example notes production cutover for public site URL" \
  'production cutover|escolinhajp\.com\.br' "$env_example"

# 4. One image for every environment: the panel gets the site URL at runtime, never at build time.
caddyfile="$repo/deploy/docker/web.Caddyfile"
check_not_grep "web.Dockerfile has no build argument for the site URL" \
  '^ARG .*SITE_URL' "$web_dockerfile"
check_not_grep "deploy.yml passes no site URL build argument" \
  '^[[:space:]]+(VITE_|NEXT_)?PUBLIC_SITE_URL=' "$deploy_workflow"
check_not_grep "compose passes no site URL build argument to web" \
  'args:' "$compose_file"
# shellcheck disable=SC2016  # the pattern matches a literal {$PUBLIC_SITE_URL}
check_grep "web.Caddyfile serves /config.json from PUBLIC_SITE_URL" \
  'respond .*siteUrl.*\{\$PUBLIC_SITE_URL\}' "$caddyfile"
check_grep "web.Caddyfile never caches /config.json" \
  'Cache-Control "no-store"' "$caddyfile"
check_grep "compose gives the web container PUBLIC_SITE_URL from the environment" \
  '^[[:space:]]+PUBLIC_SITE_URL:[[:space:]]*\$\{VITE_PUBLIC_SITE_URL:\?set VITE_PUBLIC_SITE_URL\}' "$compose_file"

# 5. Real docker compose config resolution (valid + missing-secret + missing-site-url).
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  # Copy compose file and a sample .env into a temp dir so env_file: .env resolves without touching the repo.
  cp "$compose_file" "$work/compose.staging.yml"
  cat > "$work/.env" <<'EOF'
IMAGE_TAG=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
POSTGRES_PASSWORD=test_password_aaaaaaaaaaaaaaaaaa
SITE_REVALIDATE_SECRET=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
VITE_PUBLIC_SITE_URL=https://hml.mateusdev.io
EOF

  if rendered="$(docker compose -f "$work/compose.staging.yml" --env-file "$work/.env" config 2>&1)"; then
    pass "docker compose config succeeds with valid .env"
  else
    fail "docker compose config succeeds with valid .env ($rendered)"
    rendered=""
  fi

  if grep -Fq 'API_INTERNAL_URL: http://escolinha-staging-api:3000' <<<"$rendered"; then
    pass "rendered site has API_INTERNAL_URL=http://escolinha-staging-api:3000"
  else
    fail "rendered site missing API_INTERNAL_URL=http://escolinha-staging-api:3000"
  fi

  web_block="$(awk '/^  web:$/{flag=1; next} /^  [a-z]/{flag=0} /^networks:$/{flag=0} flag' <<<"$rendered")"
  if grep -Eq '^[[:space:]]+PUBLIC_SITE_URL: https://hml.mateusdev.io$' <<<"$web_block"; then
    pass "rendered web has PUBLIC_SITE_URL=https://hml.mateusdev.io"
  else
    fail "rendered web missing PUBLIC_SITE_URL=https://hml.mateusdev.io"
  fi

  if grep -Fq 'NEXT_PUBLIC_SITE_URL: https://hml.mateusdev.io' <<<"$rendered"; then
    pass "rendered site has NEXT_PUBLIC_SITE_URL=https://hml.mateusdev.io"
  else
    fail "rendered site missing NEXT_PUBLIC_SITE_URL=https://hml.mateusdev.io"
  fi

  # Verify site is only on proxy (not internal), so site -> api traffic stays in TRUSTED_PROXY_CIDR.
  site_block="$(awk '/^  site:$/{flag=1} /^  [a-z]/ && !/^  site:$/{flag=0} /^networks:$/{flag=0} flag' <<<"$rendered")"
  if grep -Fq 'escolinha-staging-site' <<<"$site_block" && ! grep -Eq '^[[:space:]]+internal:' <<<"$site_block"; then
    pass "rendered site attaches alias on proxy only (not internal)"
  else
    fail "rendered site should attach alias on proxy only (not internal)"
  fi

  # Missing SITE_REVALIDATE_SECRET must fail compose config.
  grep -v '^SITE_REVALIDATE_SECRET=' "$work/.env" > "$work/.env.no-secret"
  if out="$(docker compose -f "$work/compose.staging.yml" --env-file "$work/.env.no-secret" config 2>&1)"; then
    fail "docker compose config fails when SITE_REVALIDATE_SECRET is unset"
  else
    if grep -Fq 'SITE_REVALIDATE_SECRET' <<<"$out"; then
      pass "docker compose config fails with message when SITE_REVALIDATE_SECRET is unset"
    else
      fail "docker compose config failure did not mention SITE_REVALIDATE_SECRET ($out)"
    fi
  fi

  # Missing VITE_PUBLIC_SITE_URL must fail compose config.
  grep -v '^VITE_PUBLIC_SITE_URL=' "$work/.env" > "$work/.env.no-site-url"
  if out="$(docker compose -f "$work/compose.staging.yml" --env-file "$work/.env.no-site-url" config 2>&1)"; then
    fail "docker compose config fails when VITE_PUBLIC_SITE_URL is unset"
  else
    if grep -Fq 'VITE_PUBLIC_SITE_URL' <<<"$out"; then
      pass "docker compose config fails with message when VITE_PUBLIC_SITE_URL is unset"
    else
      fail "docker compose config failure did not mention VITE_PUBLIC_SITE_URL ($out)"
    fi
  fi
else
  fail "docker compose is required to validate compose.staging.yml"
fi

if ((failures > 0)); then
  echo "$failures test(s) failed"
  exit 1
fi
echo "all tests passed"
