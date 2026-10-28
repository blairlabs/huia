# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Compile the two bundles. The VITE_* values are inlined by Vite, so they are
# build arguments rather than runtime environment.
FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_CONVEX_URL
ARG VITE_APP_URL
ARG VITE_AUTHENTIK_ISSUER
ARG VITE_AUTHENTIK_CLIENT_ID
ENV VITE_CONVEX_URL=$VITE_CONVEX_URL \
    VITE_APP_URL=$VITE_APP_URL \
    VITE_AUTHENTIK_ISSUER=$VITE_AUTHENTIK_ISSUER \
    VITE_AUTHENTIK_CLIENT_ID=$VITE_AUTHENTIK_CLIENT_ID
RUN pnpm build

# The server bundle leaves React, the Router and Base UI external, so the
# runtime needs the production dependency tree.
FROM base AS production-dependencies
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/server.mjs ./
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
