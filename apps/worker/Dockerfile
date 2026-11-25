# syntax=docker/dockerfile:1.7
# Build context: repository root.

FROM node:24-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/

FROM base AS build
RUN npm ci --workspace @synclab/shared --workspace @synclab/worker --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/worker apps/worker
RUN npm run build -w @synclab/shared && npm run build -w @synclab/worker

FROM base AS prod-deps
RUN npm ci --omit=dev --workspace @synclab/shared --workspace @synclab/worker \
  && npm cache clean --force

FROM node:24-alpine AS runtime
# Patched OS packages; npm, npx, corepack and yarn are removed (unused at run time, and their
# bundled packages carried CVEs).
RUN apk upgrade --no-cache && apk add --no-cache tini   && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=node:node /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=build --chown=node:node /app/apps/worker/dist ./apps/worker/dist
WORKDIR /app/apps/worker
USER node
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
