# Lectern

## Getting started

On NixOS (or with Nix), enter the shell with `nix develop`, or enable direnv (`direnv allow`). Then:

```bash
pnpm install
pnpm dev
```

## T3 Code

`t3.json` configures [T3 Code](https://t3.codes). New threads run in git worktrees, and each new worktree runs `scripts/setup-worktree.sh` before the agent starts. The script copies untracked `.env*` files (such as `.env.local`) from the main checkout without overwriting existing ones, runs `direnv allow` if direnv is installed, and runs `pnpm install --frozen-lockfile` (through `nix develop` when pnpm is not on `PATH`). You can re-run it safely.

## Scripts

```bash
pnpm dev
pnpm build
pnpm lint
pnpm format
pnpm typecheck
```

## Environment variables

### Frontend / TanStack Start (`.env.local`)

```
VITE_CONVEX_URL=
VITE_WORKOS_CLIENT_ID=
VITE_APP_URL=http://localhost:3000
```

### Server functions (never bundled into the client)

Set these in `.env.local` alongside the frontend vars:

```
WORKOS_API_KEY=
WORKOS_CLIENT_ID=
WORKOS_REDIRECT_URI=http://localhost:3000/auth/callback
```

### Convex deployment (`npx convex env set …`)

```
WORKOS_JWT_ISSUER=   # access-token `iss`: https://api.workos.com/user_management/client_xxx
WORKOS_CLIENT_ID=
WORKOS_API_KEY=
WORKOS_WEBHOOK_SECRET=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=           # Connect webhook endpoint signing secret (checkout.session.*, see below)
STRIPE_ACCOUNT_WEBHOOK_SECRET=   # v2 account event destination signing secret (capability status, see below)
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=           # Resend webhook signing secret (delivery events, see below)
EMAIL_FROM=
APP_URL=
```

#### Resend webhook

All email goes through the [`@convex-dev/resend`](https://www.npmjs.com/package/@convex-dev/resend) component. Register a webhook in the [Resend dashboard](https://resend.com/webhooks) so campaign deliveries record sent, delivered, bounced, complained, and failed status.

**Delivery events** — `https://<deployment>.convex.site/webhooks/resend`

- Enable all `email.*` events
- Set the signing secret as `RESEND_WEBHOOK_SECRET`

Campaign emails carry `List-Unsubscribe` / `List-Unsubscribe-Post` headers pointing at `https://<deployment>.convex.site/unsubscribe/one-click`, which mail clients POST to for one-click unsubscribe. Nothing to configure.

#### Stripe webhooks

Register two webhook endpoints in the [Stripe dashboard](https://dashboard.stripe.com/webhooks).

**Checkout** — `https://<deployment>.convex.site/webhooks/stripe`

- Events from connected accounts
- Listen for `checkout.session.*`
- Set the signing secret as `STRIPE_WEBHOOK_SECRET`

**Accounts** — `https://<deployment>.convex.site/webhooks/stripe/accounts`

- Events from your account
- Listen for `v2.core.account[configuration.merchant].capability_status_updated`
- Set the signing secret as `STRIPE_ACCOUNT_WEBHOOK_SECRET`
