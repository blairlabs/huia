# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .

ARG VITE_SENTRY_RELEASE
ARG SENTRY_ORG
ARG SENTRY_PROJECT
ARG SENTRY_URL
ENV VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    SENTRY_ORG=$SENTRY_ORG \
    SENTRY_PROJECT=$SENTRY_PROJECT \
    SENTRY_URL=$SENTRY_URL
RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN \
    pnpm build && find .output -name '*.map' -delete

FROM base AS production-deps
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

FROM docker:29.10.0-cli@sha256:34507eb5069d8be82c95dd3b6987d4250fd5fee49b82e2509b7d7a7030740d6d AS docker-cli

FROM docker/compose-bin:v5.8.0@sha256:c9f99a4efa43ca83e5acc056da938c38504010c10a2dd804569032be5d3b0dd5 AS docker-compose

FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS runtime
ARG VITE_SENTRY_RELEASE
ARG HUIA_SENTRY_DSN
ENV NODE_ENV=production \
    PORT=3000 \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    HUIA_SENTRY_DSN=$HUIA_SENTRY_DSN
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends --only-upgrade \
        libpam-modules libpam-modules-bin libpam-runtime libpam0g \
    && rm -rf /var/lib/apt/lists/*
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-compose /docker-compose /usr/local/lib/docker/cli-plugins/docker-compose
COPY --from=production-deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY convex ./convex
COPY shared ./shared
COPY deploy ./deploy
COPY --from=build /app/.output ./.output
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    && printf '#!/bin/sh\nexec node /app/deploy/cli/main.ts "$@"\n' >/usr/local/bin/huia \
    && chmod 755 /usr/local/bin/huia
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
