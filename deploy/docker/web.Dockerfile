# syntax=docker/dockerfile:1
# Build context: repository root.
FROM node:24-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@escolinha/web..."
ARG VITE_PUBLIC_SITE_URL
RUN test -n "$VITE_PUBLIC_SITE_URL" \
    && printf '%s\n' "$VITE_PUBLIC_SITE_URL" | grep -Eq '^https://[^[:space:]/]+' \
    || { echo "ERROR: VITE_PUBLIC_SITE_URL must be an https:// URL (got: '${VITE_PUBLIC_SITE_URL}')" >&2; exit 1; }
RUN pnpm --filter "@escolinha/web..." build

FROM caddy:2-alpine AS runtime
ENV XDG_DATA_HOME=/tmp/caddy XDG_CONFIG_HOME=/tmp/caddy
COPY deploy/docker/web.Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]
