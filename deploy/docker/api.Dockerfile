# syntax=docker/dockerfile:1
# Build context: repository root.
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts --filter "@escolinha/api..."
RUN pnpm --filter "@escolinha/api..." build \
 && pnpm --filter @escolinha/api deploy --legacy --prod --ignore-scripts /out \
 && rm -rf /out/dist /out/drizzle /out/seed-assets \
 && cp -r apps/api/dist apps/api/drizzle apps/api/seed-assets /out/

FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS runtime
ARG APP_COMMIT=dev
ENV NODE_ENV=production APP_COMMIT=$APP_COMMIT PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out/ /app/
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
