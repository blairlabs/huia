# syntax=docker/dockerfile:1

FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN npm install --global corepack@0.37.0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches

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

FROM docker:29.10.2-cli@sha256:cc8dfc3346c62e18fef4a763004e6a4a09edbe23c2796b5a531bc416fea27439 AS docker-cli

FROM golang:1.27.5-alpine@sha256:5f45016684b61f62471a0fb44e9f5db16a4583df2cd2897c8e601123415c124d AS docker-compose
ARG COMPOSE_VERSION=v5.8.1
WORKDIR /src
ADD --checksum=sha256:5ed75d95a0aface6495a2aefc0a46c1fb56d0889abdf0840dc02c372a2ae7430 \
    https://codeload.github.com/docker/compose/tar.gz/refs/tags/${COMPOSE_VERSION} /compose.tar.gz
RUN tar -xzf /compose.tar.gz --strip-components=1 \
    && go get golang.org/x/net@v0.64.0 \
    && CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X github.com/docker/compose/v5/internal.Version=${COMPOSE_VERSION}" -o /docker-compose ./cmd

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS runtime
ARG VITE_SENTRY_RELEASE
ENV NODE_ENV=production \
    PORT=3000 \
    VITE_SENTRY_RELEASE=$VITE_SENTRY_RELEASE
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
