# Eventful

A unified event platform: organisations, events, registration, ticketing, and QR check-in.

## Getting started

```bash
pnpm install
pnpm dev        # runs Vite + Convex together
```

`pnpm dev` starts the Vite dev server and `convex dev`. On first run, Convex
prompts you to select or create a deployment.

## Scripts

```bash
pnpm dev          # Vite + Convex
pnpm build        # production build
pnpm lint         # oxlint
pnpm format       # oxfmt
pnpm typecheck    # tsc --noEmit
```

## Environment variables

Frontend / TanStack Start (`.env.local`):

```
VITE_CONVEX_URL=          # set automatically by `convex dev`
VITE_WORKOS_CLIENT_ID=
VITE_APP_URL=             # e.g. http://localhost:3000
WORKOS_API_KEY=           # server functions (invitations)
WORKOS_CLIENT_ID=
WORKOS_REDIRECT_URI=      # e.g. http://localhost:3000/auth/callback
```

Convex deployment (`npx convex env set …`):

```
WORKOS_AUTHKIT_DOMAIN=    # AuthKit OIDC issuer
WORKOS_CLIENT_ID=
WORKOS_API_KEY=
WORKOS_WEBHOOK_SECRET=
RESEND_API_KEY=
EMAIL_FROM=
APP_URL=
```
