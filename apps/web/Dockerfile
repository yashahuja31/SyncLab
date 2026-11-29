# syntax=docker/dockerfile:1.7
# Build context: repository root.

FROM node:24-alpine AS build
WORKDIR /app
# Optional Clerk sign-in: the publishable key is public and baked into the bundle at build time.
ARG VITE_CLERK_PUBLISHABLE_KEY=
ENV VITE_CLERK_PUBLISHABLE_KEY=${VITE_CLERK_PUBLISHABLE_KEY}
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @synclab/shared --workspace @synclab/web --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
# The landing page shows the measured benchmark (bench/results.json), imported at build time.
COPY bench/results.json bench/results.json
RUN npm run build -w @synclab/shared && npm run build -w @synclab/web

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
# The base image lags behind Alpine's security fixes: upgrade its packages, then drop back to
# the unprivileged nginx user.
USER root
RUN apk upgrade --no-cache
USER 101
COPY apps/web/nginx.conf /etc/nginx/templates/default.conf.template
ENV CLERK_CSP_HOSTS=
ENV TERMINAL_FRAME_ORIGIN=http://*.localhost:9471
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
