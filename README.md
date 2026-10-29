# Lectern

Event registration and ticketing for one organisation.

## Getting started

Install Node.js 24 or later and any recent pnpm. pnpm switches itself to the version pinned in `packageManager` in `package.json`. Then:

```bash
pnpm install
pnpm dev       # local Convex backend + app, no env vars needed
pnpm db:seed   # load the fixed dev dataset (no-op if already seeded)
```

`pnpm dev` starts an anonymous local Convex backend (state in `.convex/`, so it goes away with the checkout) and the app on the first free port from 3000. The port is saved in `.dev-ports.json` and reused, so several worktrees can run at once.

### Local sign-in

`pnpm dev` runs a small OpenID Connect issuer from this repo (`scripts/emulators/localAuth/`) on the first free port from 4100. It speaks the same shape as Authentik: authorization code with PKCE, RS256 ID tokens, and a JWKS endpoint. Convex checks its tokens with the same `customJwt` provider a real Authentik issuer uses, so there is no Authentik process and no passwords.

Open the app and click **Continue**. The issuer's login page lists the seeded accounts; pick one. To switch, sign out and pick again. Its account list is rebuilt on each start from `convex/lib/devSeedFixtures.ts` plus the users already in the local Convex database, with pinned subjects, so a fresh database still lines up with a later `pnpm db:seed`, and people created at runtime show up after a restart.

| Account               | Sees                                                        |
| --------------------- | ----------------------------------------------------------- |
| `olivia@lectern.test` | The organisation's dashboard. She is the seeded admin.      |
| `sam@lectern.test`    | The holding screen: he has signed in but has no access yet. |

Sign in as Olivia, open **Access**, and grant Sam access to try both sides.

The issuer keeps everything but its signing key in memory. The key is generated on first run under `.dev/` so sessions survive a restart. Never use this issuer anywhere real.

### Dev dataset

`pnpm db:seed` loads a small fixed dataset, enough to see every screen with realistic data. Dates are relative to the day you seed, so upcoming events stay upcoming.

- **UOACYS**, the one organisation, with branding (icon, logo, accent colour) and a public description.
- Olivia is the admin. Sam has signed in and has no membership.
- A free meetup with custom participant fields, answers, a sent campaign with mixed delivery results, a scheduled campaign and a badge template; a NZ$25 workshop with discount codes (`EARLYBIRD` 20% off, `FRIENDS` $5 off, inactive `CREW`); a waitlist event with entries; a past, closed night market with most participants checked in; a draft hackathon; and two more free events.
- 50 registrations in total, plus event images.

Seeding sends no email. `pnpm db:reset` empties the local database, file storage and the Stripe emulator's state, then seeds again. Both scripts work whether or not `pnpm dev` is running, and refuse to touch a cloud deployment. The dataset is data in `convex/lib/devSeedFixtures.ts` (people and the organisation) and `convex/lib/devSeedEvents.ts` (everything else).

### Payments locally

`pnpm dev` also runs a Stripe emulator (`scripts/emulators/stripe/`, port 4200 or the next free one) and points the Stripe SDK at it, so no Stripe account or keys are needed. Paid checkout opens the emulator's checkout page, with **Pay**, **Cancel** and **Let it expire** buttons. Each action sends the same signed webhooks Stripe would. The NZ$25 workshop exercises paid checkout. Emulator state lives in `.convex/stripe-emulator.json` and `pnpm db:reset` clears it. When Lectern calls a Stripe route the emulator doesn't implement, the emulator logs it and returns a Stripe-style 404.

There is one Stripe account: the one that owns `STRIPE_SECRET_KEY`. There is no Connect onboarding.

### Email locally

Against a local backend with no `RESEND_API_KEY`, email is not sent. It lands in a dev outbox you can read at `/dev/mailbox` (`pnpm dev` prints the URL). Each captured email is then marked sent and delivered through the same code that handles Resend webhooks, so campaign delivery stats move as they would in production. To send real email locally, set `RESEND_API_KEY` (and `EMAIL_FROM`) on the local deployment with `npx convex env set`.

## T3 Code

`t3.json` configures [T3 Code](https://t3.codes). New threads run in git worktrees, and each new worktree runs `scripts/setup-worktree.sh` before the agent starts. The script runs `pnpm install --frozen-lockfile` and `pnpm db:seed`. You can re-run it safely.

## Scripts

```bash
pnpm dev        # local backend and emulators, no env vars
pnpm dev:real   # real services, secrets from Infisical
pnpm env:sync   # copy Infisical /convex to the cloud dev deployment
pnpm db:seed
pnpm db:reset
pnpm build
pnpm start      # serve .output/server/index.mjs on PORT
pnpm lint
pnpm format
pnpm typecheck
pnpm check:changed   # fast checks for this branch's changes since origin/main
pnpm test
```

`pnpm install` points git at `.githooks`, so a commit also formats and lints the staged files. That hook is a convenience, never a gate: `git commit --no-verify` skips it, and CI runs the full checks.

## Deployment

CI builds the app into a container and pushes it to GHCR. The host runs that image behind Caddy, and the host config lives outside this repo. Convex stays on the Convex-hosted product, so the container carries no secrets.

## Real integrations

`pnpm dev:real` runs the app against a cloud dev Convex deployment, Authentik, Stripe and Resend, with secrets from [Infisical](https://infisical.com). No emulators run in this mode.

### One-time setup

1. Log in to Convex (`npx convex login`) and create a dev deployment for the project.
2. Log in to Infisical: `infisical login`.
3. Link the repo: run `infisical init` in the repo root and pick the project. Commit the `.infisical.json` it writes; it holds the project id, not secrets.
4. In the project's `dev` environment, create two folders and add the variables below.

`/web` is injected into the app (Vite and server functions):

```
CONVEX_DEPLOYMENT=dev:<deployment-name>
VITE_CONVEX_URL=https://<deployment-name>.convex.cloud
VITE_APP_URL=http://localhost:3000
VITE_AUTHENTIK_ISSUER=https://<authentik>/application/o/<slug>/
VITE_AUTHENTIK_CLIENT_ID=
```

`/convex` is copied to the Convex deployment's env:

```
AUTHENTIK_ISSUER=https://<authentik>/application/o/<slug>/   # trailing slash required
AUTHENTIK_CLIENT_ID=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
RESEND_API_KEY=
RESEND_WEBHOOK_SECRET=           # Resend webhook signing secret (delivery events, see below)
EMAIL_FROM=
APP_URL=http://localhost:3000
```

The Authentik provider is a public client using PKCE. Its redirect URI is `<VITE_APP_URL>/auth/callback`, and it must allow the `offline_access` scope so the app can refresh an ID token without sending the person back to sign in. The issuer string must be identical in both folders, including the trailing slash.

### Running

`pnpm dev:real` sets any `/convex` value that differs on the deployment named by `CONVEX_DEPLOYMENT`, then starts the app and `convex dev` with `/web` in the environment. It prints variable names, never values. It refuses to start if `CONVEX_DEPLOYMENT` is not a cloud deployment or if either folder holds a local emulator value. Run `pnpm env:sync` after changing `/convex` secrets while the app is running.

`convex dev` writes the cloud deployment into `.env.local`; `pnpm dev:real` restores the file when it exits, so `pnpm dev` stays local.

### First admin

The first person to sign in becomes the admin. Anyone else who signs in gets a user row and the holding screen until an admin grants them access on **Access**. Authentik groups are not read; Lectern is the list of admins.

On a fresh deployment with no organisation row, `ensureOrg` creates a public organisation named **Organisation** as part of the first sign-in. It does not fail with "Organisation is not set up". Rename the organisation in **Settings** after signing in.

### Notifications

Outbound Notifications live on **Settings → Notifications**. Add as many destinations as needed, each with its own event toggles:

- **Discord webhook** — paste the channel webhook URL from the channel's settings → Integrations → Webhooks.
- **Pushover** — create a Pushover application for its application token, and copy your user key from Pushover's dashboard. Each Notification stores both credentials.

Lectern posts when something happens, such as a registration, check-in, payment, Campaign, or Event change. Each Notification chooses which events it receives. Messages include the person's name where relevant, Event details, a count, and a dashboard link; they never include email addresses, Participant Field answers, or Ticket links. Email notifications are not supported yet.

### Webhooks

Inbound webhooks for email delivery and payments:

#### Resend webhook

All email goes through the [`@convex-dev/resend`](https://www.npmjs.com/package/@convex-dev/resend) component. Register a webhook in the [Resend dashboard](https://resend.com/webhooks) so campaign deliveries record sent, delivered, bounced, complained, and failed status.

**Delivery events** — `https://<deployment>.convex.site/webhooks/resend`

- Enable all `email.*` events
- Set the signing secret as `RESEND_WEBHOOK_SECRET`

#### Stripe webhook

Register one webhook endpoint in the [Stripe dashboard](https://dashboard.stripe.com/webhooks) on the account that owns `STRIPE_SECRET_KEY`.

**Checkout** — `https://<deployment>.convex.site/webhooks/stripe`

- Listen for `checkout.session.*`
- Set the signing secret as `STRIPE_WEBHOOK_SECRET`
