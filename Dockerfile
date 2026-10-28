# syntax=docker/dockerfile:1

# Nitro bundles the server and its dependencies into .output, so the runtime
# stage needs neither pnpm nor node_modules.
FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .

# Vite inlines these into both bundles, so they are build arguments rather
# than runtime environment.
ARG VITE_CONVEX_URL
ARG VITE_APP_URL
ARG VITE_AUTHENTIK_ISSUER
ARG VITE_AUTHENTIK_CLIENT_ID
ENV VITE_CONVEX_URL=$VITE_CONVEX_URL \
    VITE_APP_URL=$VITE_APP_URL \
    VITE_AUTHENTIK_ISSUER=$VITE_AUTHENTIK_ISSUER \
    VITE_AUTHENTIK_CLIENT_ID=$VITE_AUTHENTIK_CLIENT_ID
RUN pnpm build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY --from=build /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
