# syntax=docker/dockerfile:1

FROM node:24-alpine@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS base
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

FROM oven/bun:1.4.4-alpine@sha256:4cf82f5686b196504fe119db3fcd9185b191f82ece82c40680e597228ec6070a AS runtime
ARG VITE_SENTRY_RELEASE
ARG HUIA_SENTRY_DSN
ENV NODE_ENV=production \
    PORT=3000 \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE \
    HUIA_SENTRY_DSN=$HUIA_SENTRY_DSN
WORKDIR /app
RUN apk upgrade --no-cache
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-compose /docker-compose /usr/local/lib/docker/cli-plugins/docker-compose
COPY --from=production-deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY convex ./convex
COPY shared ./shared
COPY deploy ./deploy
COPY --from=build /app/.output ./.output
RUN rm /usr/local/bin/bunx \
    && printf '#!/bin/sh\nexec bun /app/deploy/cli/main.ts "$@"\n' >/usr/local/bin/huia \
    && chmod 755 /usr/local/bin/huia
USER bun
EXPOSE 3000
CMD ["bun", ".output/server/index.mjs"]
